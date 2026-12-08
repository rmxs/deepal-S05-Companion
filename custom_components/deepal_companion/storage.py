"""Lossless cold-history storage; no saved readings are expired or downsampled."""
from __future__ import annotations

import json
import logging
import math
import time
import zlib

HOUR = 3600
HOT_DAYS = 30
VERIFY_EVERY = 6 * 3600  # how often Health reads every stored block again
_LOGGER = logging.getLogger(__name__)


class DamagedBlock(RuntimeError):
    """A compressed hour of readings that cannot be read. The stored bytes are never changed or removed."""


class HistoryStorage:
    @staticmethod
    def _unpack(blob):
        try:
            rows = [{"t": t, "state": state, "unit": unit} for t, state, unit in json.loads(zlib.decompress(blob))]
        except Exception as error:  # noqa: BLE001 - bad compression, text or shape: all mean this hour cannot be read
            raise DamagedBlock("A stored hour of history is damaged") from error
        if any(type(row["t"]) not in (int, float) or not math.isfinite(row["t"]) for row in rows):
            raise DamagedBlock("A stored hour of history is damaged")
        return rows

    def _block(self, vehicle, entity, bucket, blob):
        try:
            return self._unpack(blob)
        except DamagedBlock:
            self._note_damage(vehicle, entity, bucket)
            raise

    def _note_damage(self, vehicle, entity, bucket):
        """Remember a damaged block for Health. Each is logged once, and only the first few: never the contents."""
        found = self.__dict__.setdefault("damaged", set())
        if (vehicle, entity, bucket) not in found:
            found.add((vehicle, entity, bucket))
            if len(found) <= 5:
                _LOGGER.warning("Companion history: the stored hour starting %s of %s is damaged and is left out", int(bucket), entity)

    def damaged_blocks(self, vehicle, now=None, db=None):
        """Every stored block of a vehicle that cannot be read: {"count", "first", "last"} (hour starts), or None.
        The whole archive is read at most once every VERIFY_EVERY; damage found by other reads counts at once."""
        now = time.time() if now is None else now
        checked = self.__dict__.setdefault("_verified", {})
        if now - checked.get(vehicle, -VERIFY_EVERY) >= VERIFY_EVERY:
            with self._use(db) as conn:
                for row in conn.execute("SELECT entity,bucket,data FROM reading_blocks WHERE vehicle=?", (vehicle,)):
                    try:
                        self._block(vehicle, row["entity"], row["bucket"], row["data"])
                    except DamagedBlock:
                        pass
            checked[vehicle] = now
        hours = [bucket for car, _, bucket in list(self.__dict__.get("damaged", ())) if car == vehicle]
        return {"count": len(hours), "first": min(hours), "last": max(hours)} if hours else None

    def _prior_reading(self, db, vehicle, entity, end, unit_only=False, damaged=None):
        extra = " AND unit<>''" if unit_only else ""
        row = db.execute("SELECT t,state,unit FROM readings WHERE vehicle=? AND entity=? AND t<=?" +
                         extra + " ORDER BY t DESC LIMIT 1", (vehicle, entity, end)).fetchone()
        best = dict(row) if row else None
        for packed in db.execute("SELECT bucket,data FROM reading_blocks WHERE vehicle=? AND entity=? "
                                 "AND bucket<=? ORDER BY bucket DESC", (vehicle, entity, end)):
            if best and packed["bucket"] + HOUR <= best["t"]:
                break
            try:
                stored = self._block(vehicle, entity, packed["bucket"], packed["data"])
            except DamagedBlock:
                if damaged is None:
                    raise
                damaged.append(packed["bucket"])
                # What held at that time is unknown: an older reading must not stand in for it.
                return best if best and best["t"] >= packed["bucket"] else None
            candidate = next((r for r in reversed(stored)
                              if r["t"] <= end and (not unit_only or r["unit"])), None)
            if candidate:
                if best is None or candidate["t"] > best["t"]:
                    best = candidate
                break
        return best

    def _history_rows(self, db, vehicle, entity, start, end, apply_exclusions=True, damaged=None):
        """Readings of one entity. A damaged block raises DamagedBlock, so nothing calculates from part of the data;
        a caller that passes a `damaged` list instead gets the readable rows and the hour starts that are missing."""
        rows = {}
        for packed in db.execute("SELECT bucket,data FROM reading_blocks WHERE vehicle=? AND entity=? "
                                 "AND bucket>=? AND bucket<=? ORDER BY bucket",
                                 (vehicle, entity, start // HOUR * HOUR, end)):
            try:
                stored = self._block(vehicle, entity, packed["bucket"], packed["data"])
            except DamagedBlock:
                if damaged is None:
                    raise
                damaged.append(packed["bucket"])
                continue
            for row in stored:
                if start < row["t"] <= end:
                    rows[row["t"]] = row
        # A later correction at the same timestamp takes precedence over its cold copy.
        for row in db.execute("SELECT t,state,unit FROM readings WHERE vehicle=? AND entity=? "
                              "AND t>? AND t<=? ORDER BY t", (vehicle, entity, start, end)):
            rows[row["t"]] = dict(row)
        before = self._prior_reading(db, vehicle, entity, start, damaged=None if damaged is None else [])
        if before:
            rows[before["t"]] = before
        excluded = db.execute("SELECT start,end FROM reading_exclusions WHERE vehicle=? AND entity=? AND end>=? AND start<=?",
                              (vehicle, entity, min(rows) if rows else start, end)).fetchall() if apply_exclusions else []
        if excluded:  # readings a user removed from the curve, whether hot or already compressed
            rows = {t: r for t, r in rows.items() if not any(x["start"] <= t <= x["end"] for x in excluded)}
        return [rows[t] for t in sorted(rows)]

    def maintain_storage(self, vehicle, now=None, limit=64):
        """Compress a bounded batch of dense hours older than 30 days, atomically."""
        now = time.time() if now is None else now
        if type(limit) is not int or not 1 <= limit <= 256:
            raise ValueError("Invalid maintenance batch size")
        cutoff = (now - HOT_DAYS * 86400) // HOUR * HOUR
        processed = readings = 0
        with self.connect() as db:
            # The time index avoids grouping the recent, high-volume history.
            groups = list(db.execute(
                "SELECT entity,CAST(t / ? AS INTEGER)*? AS bucket,COUNT(*) AS n "
                "FROM readings WHERE vehicle=? AND t<? GROUP BY entity,bucket "
                "HAVING COUNT(*)>=8 ORDER BY bucket,entity LIMIT ?",
                (HOUR, HOUR, vehicle, cutoff, limit + 1)))
            for group in groups[:limit]:
                entity, bucket = group["entity"], group["bucket"]
                existing = db.execute("SELECT data FROM reading_blocks WHERE vehicle=? AND entity=? AND bucket=?",
                                      (vehicle, entity, bucket)).fetchone()
                try:
                    values = {r["t"]: r for r in self._block(vehicle, entity, bucket, existing["data"])} if existing else {}
                except DamagedBlock:
                    continue  # the damaged block and its newer rows both stay exactly as they are
                hot = list(db.execute("SELECT t,state,unit FROM readings WHERE vehicle=? AND entity=? AND t>=? AND t<? ORDER BY t",
                                      (vehicle, entity, bucket, bucket + HOUR)))
                values.update({r["t"]: dict(r) for r in hot})
                payload = json.dumps([[t, values[t]["state"], values[t]["unit"]] for t in sorted(values)],
                                     ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode()
                packed = zlib.compress(payload, level=6)
                # Verify the encoded payload before deleting its row representation.
                if zlib.decompress(packed) != payload:
                    raise RuntimeError("History compression verification failed")
                db.execute("INSERT INTO reading_blocks VALUES(?,?,?,?,?) ON CONFLICT(vehicle,entity,bucket) "
                           "DO UPDATE SET count=excluded.count,data=excluded.data",
                           (vehicle, entity, bucket, len(values), packed))
                db.execute("DELETE FROM readings WHERE vehicle=? AND entity=? AND t>=? AND t<?",
                           (vehicle, entity, bucket, bucket + HOUR))
                readings += len(hot)
                processed += 1
        # New archives reclaim pages incrementally; existing archives reuse freed pages.
        # These operations run after the data transaction has committed.
        if processed:
            with self.connect() as db:
                db.execute("PRAGMA incremental_vacuum(256)").fetchall()
                db.execute("PRAGMA optimize")
                db.execute("PRAGMA wal_checkpoint(PASSIVE)").fetchall()
        return {"blocks": processed, "readings": readings, "more": len(groups) > limit}

    def storage_stats(self):
        from pathlib import Path
        with self.connect() as db:
            hot = db.execute("SELECT COUNT(*) FROM readings").fetchone()[0]
            cold = db.execute("SELECT COALESCE(SUM(count),0),COUNT(*),COALESCE(SUM(LENGTH(data)),0) FROM reading_blocks").fetchone()
            return {"database_bytes": Path(self.path).stat().st_size,
                    "wal_bytes": Path(self.path + "-wal").stat().st_size if Path(self.path + "-wal").exists() else 0,
                    "hot_readings": hot, "compressed_readings": cold[0], "compressed_blocks": cold[1],
                    "compressed_bytes": cold[2], "hot_days": HOT_DAYS,
                    "reusable_bytes": db.execute("PRAGMA freelist_count").fetchone()[0] * db.execute("PRAGMA page_size").fetchone()[0]}
