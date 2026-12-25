/* settled(page, ms): wait until the page has come to rest, at most `ms`.

   For the pauses after a resize, a navigation or an opened window, where a test only needs the layout to be final. At
   rest means: every picture has loaded, no finite animation or transition runs, and the place, size, class and text of
   every element (open shadow roots included) stayed the same for QUIET ms. If that never happens the full `ms` passes,
   exactly like the fixed wait it replaces, and the assertion after it decides.

   Keep page.waitForTimeout where the time itself is the subject: a long press, a value that must NOT change, a debounce,
   a closing guard, a running label.

   SETTLED_VERIFY=1 also waits the rest of `ms` and prints SETTLED_DIFF with the calling line when anything on the page
   still changed. A call that prints it needs the fixed wait back. */
const QUIET = 120, STEP = 30;
const spent = { asked: 0, used: 0 };

const probe = async ([limit, quiet, step]) => {
  const look = () => {
    const parts = []; let busy = false;
    const walk = root => {
      if (root.getAnimations && root.getAnimations().some(a => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime))) busy = true;
      for (const n of root.querySelectorAll('*')) {
        if (n.localName === 'img' && n.getAttribute('src') && !n.complete && n.getClientRects().length) busy = true;
        const b = n.getBoundingClientRect();
        parts.push(n.localName, Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height), n.getAttribute('class') || '', n.scrollTop | 0, n.scrollLeft | 0,
          n.childElementCount ? '' : n.textContent);
        if (n.shadowRoot) walk(n.shadowRoot);
      }
    };
    walk(document);
    return { busy, sign: parts.join('|') };
  };
  const start = performance.now(); let last = null, since = start;
  for (;;) {
    const now = performance.now(), seen = look();
    if (seen.busy || seen.sign !== last) { last = seen.sign; since = now; }
    window.__settledSign = last;
    if (!seen.busy && now - since >= quiet) return true;
    if (now - start + step >= limit) return false;
    await new Promise(done => setTimeout(done, step));
  }
};

module.exports = async (page, ms) => {
  const start = Date.now(), rest = () => Math.max(0, ms - (Date.now() - start));
  const calm = await page.evaluate(probe, [ms, QUIET, STEP]).catch(() => false);  // a page that is navigating: the full wait
  spent.asked += ms; spent.used += Math.min(ms, Date.now() - start);
  if (!calm) { await page.waitForTimeout(rest()); return; }
  if (!process.env.SETTLED_VERIFY) return;
  const early = Date.now() - start, before = await page.evaluate(() => window.__settledSign);
  await page.waitForTimeout(rest());
  await page.evaluate(probe, [1, 0, 1]);
  const after = await page.evaluate(() => window.__settledSign);
  if (before === after) return;
  const a = before.split('|'), b = after.split('|'), at = a.findIndex((x, i) => x !== b[i]);
  const where = (new Error().stack.split('\n').find(l => /test_\w+\.cjs/.test(l)) || '').replace(/.*[\\/]/, '').replace(')', '');
  console.log('SETTLED_DIFF ' + where + ' settled after ' + early + ' of ' + ms + ' ms: ' + JSON.stringify([a.length, b.length, a.slice(at - 6, at + 4), b.slice(at - 6, at + 4)]).slice(0, 500));
};
if (process.env.SETTLED_VERIFY || process.env.SETTLED_REPORT) process.on('exit', () => console.log('SETTLED asked ' + spent.asked + ' ms, used ' + spent.used + ' ms'));
