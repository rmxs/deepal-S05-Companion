/* Feature showcase generator.

     node docs/showcase/build.cjs capture   screenshots of the built card and Control Center (set MDI_DIR, see capture.cjs)
     node docs/showcase/build.cjs banners   1920x1080 WebP banners from template.html + banners.json
     node docs/showcase/build.cjs animate   the animated liquid gauge, from the frames the capture saved

   SHOTS  screenshot folder (default <temp>/deepal-showcase)      OUT  output folder (default docs/images)
   ONLY   comma-separated shot names (capture) or banner ids (banners) */
const fs = require('fs'), path = require('path'), os = require('os'), { spawnSync } = require('child_process'), { pathToFileURL } = require('url');
const root = path.resolve(__dirname, '..', '..');
const SHOTS = process.env.SHOTS || path.join(os.tmpdir(), 'deepal-showcase');
const OUT = process.env.OUT || path.join(root, 'docs', 'images');
const chromium = () => require(process.env.PLAYWRIGHT_MODULE || path.join(root, 'node_modules', 'playwright-core')).chromium;

function capture() {
  const run = spawnSync(process.execPath, ['-r', path.join(__dirname, 'preload.cjs'), path.join(root, 'tests', 'test_browser.cjs')], {
    cwd: root, stdio: 'inherit',
    env: { ...process.env, SHOTS, CHARGING_EDITS_ONLY: '1', PREVIEW_MODULE: path.join(__dirname, 'capture.cjs') },
  });
  process.exitCode = run.status ?? 1;
}

/* Chromium is the encoder: PNG in, WebP out, so no image library is needed. */
const toWebp = async (page, png, quality) => Buffer.from(await page.evaluate(async ({ data, quality }) => {
  const img = new Image(); img.src = 'data:image/png;base64,' + data; await img.decode();
  const canvas = document.createElement('canvas'); canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
  canvas.getContext('2d').drawImage(img, 0, 0);
  return canvas.toDataURL('image/webp', quality).split(',')[1];
}, { data: png.toString('base64'), quality }), 'base64');

async function banners() {
  const only = (process.env.ONLY || '').split(',').filter(Boolean);
  const list = JSON.parse(fs.readFileSync(path.join(__dirname, 'banners.json'), 'utf8')).filter(b => !only.length || only.includes(b.id));
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium().launch({ args: ['--allow-file-access-from-files'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await page.goto(pathToFileURL(path.join(__dirname, 'template.html')).href);
    for (const banner of list) {
      const missing = banner.shots.filter(s => !fs.existsSync(path.join(SHOTS, s.src + '.png'))).map(s => s.src);
      if (missing.length) { console.warn('skipped', banner.id, 'missing shot:', missing.join(', ')); process.exitCode = 1; continue; }
      /* the hero's car is the app's own layered artwork, read in place */
      /* the far-side doors sit behind the body (the card clips them), so only the near side is stacked over the base */
      const iso = path.join(root, 'custom_components', 'deepal_companion', 'frontend', 'images', 'iso');
      const car = banner.car && ['base', 'trunk_closed', 'hood_closed', '~window_rear_left_closed', 'door_rear_left_closed', '~window_front_left_closed', 'door_front_left_closed']
        .map(layer => pathToFileURL(path.join(iso, layer[0] === '~' ? 'common' : banner.car, layer.replace('~', '') + '.webp')).href);
      await page.evaluate(b => window.render(b), { ...banner, car, shots: banner.shots.map(s => ({ ...s, src: pathToFileURL(path.join(SHOTS, s.src + '.png')).href })) });
      const file = path.join(OUT, (banner.file || 'feature-' + banner.id) + '.webp');
      fs.writeFileSync(file, await toWebp(page, await page.screenshot(), 0.92));
      console.log(path.basename(file), Math.round(fs.statSync(file).size / 1024) + ' kB');
    }
  } finally { await browser.close(); }
}

/* Animated WebP container: a VP8X header, a loop chunk, then one ANMF chunk per still WebP frame. */
function animatedWebp(frames, width, height, delay) {
  const chunk = (name, body) => { const head = Buffer.alloc(8); head.write(name); head.writeUInt32LE(body.length, 4); return Buffer.concat([head, body, Buffer.alloc(body.length % 2)]); };
  const u24 = (buffer, value, at) => buffer.writeUIntLE(value, at, 3);
  const vp8x = Buffer.alloc(10); vp8x[0] = 0x02; u24(vp8x, width - 1, 4); u24(vp8x, height - 1, 7);
  const anim = Buffer.alloc(6);
  const parts = frames.map(still => {
    let at = 12, image = Buffer.alloc(0);
    while (at < still.length) {
      const name = still.toString('ascii', at, at + 4), size = still.readUInt32LE(at + 4), whole = 8 + size + (size % 2);
      if (name === 'VP8 ' || name === 'VP8L' || name === 'ALPH') image = Buffer.concat([image, still.subarray(at, at + whole)]);
      at += whole;
    }
    const head = Buffer.alloc(16); u24(head, width - 1, 6); u24(head, height - 1, 9); u24(head, delay, 12); head[15] = 0x02;
    return chunk('ANMF', Buffer.concat([head, image]));
  });
  const body = Buffer.concat([Buffer.from('WEBP'), chunk('VP8X', vp8x), chunk('ANIM', anim), ...parts]);
  const head = Buffer.alloc(8); head.write('RIFF'); head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

async function animate() {
  const dir = path.join(SHOTS, 'gauge-frames');
  const { delay } = JSON.parse(fs.readFileSync(path.join(dir, 'frames.json'), 'utf8'));
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.png')).sort();
  const browser = await chromium().launch();
  try {
    const page = await browser.newPage(), frames = [];
    for (const f of files) frames.push(await toWebp(page, fs.readFileSync(path.join(dir, f)), 0.85));
    const first = fs.readFileSync(path.join(dir, files[0]));
    fs.mkdirSync(OUT, { recursive: true });
    const file = path.join(OUT, 'feature-liquid-gauge-animated.webp');
    fs.writeFileSync(file, animatedWebp(frames, first.readUInt32BE(16), first.readUInt32BE(20), delay));
    console.log(path.basename(file), files.length + ' frames', Math.round(fs.statSync(file).size / 1024) + ' kB');
  } finally { await browser.close(); }
}

const task = { capture, banners, animate }[process.argv[2]];
if (!task) { console.error('usage: node docs/showcase/build.cjs capture|banners|animate'); process.exit(2); }
Promise.resolve(task()).catch(error => { console.error(error); process.exitCode = 1; });
