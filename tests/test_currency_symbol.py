"""Guard: money labels follow the Home Assistant currency, so no source or hand-written frontend file hard-codes the euro sign."""

import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCANNED = [
    *sorted((ROOT / "source").glob("*.js")),
    *sorted((ROOT / "source").glob("*.html")),
    *sorted((ROOT / "custom_components" / "deepal_companion" / "frontend").glob("*.js")),
    *sorted((ROOT / "custom_components" / "deepal_companion" / "frontend" / "energy").glob("*.js")),
]


class CurrencySymbolTests(unittest.TestCase):
    def test_no_hardcoded_euro_sign(self):
        offenders = []
        for path in SCANNED:
            for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
                if "€" in line:
                    offenders.append(f"{path.relative_to(ROOT)}:{number}")
        self.assertEqual(offenders, [], "Use currencySymbol()/haFmt().symbol instead of a fixed euro sign")


if __name__ == "__main__":
    unittest.main()
