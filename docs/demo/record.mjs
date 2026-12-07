// Records the Control Room hero demo: real UI + fake API + injected cursor, captured as a CDP screencast.
//   node record.mjs [--mobile] [--keep]
import {chromium} from 'playwright-core';
import ffmpegPath from 'ffmpeg-static';
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createDemo} from './server.mjs';
import {DEMO_TIME_ZONE} from './fixtures.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const assets = fileURLToPath(new URL('../assets/', import.meta.url));
const scratch = process.env.DEMO_TMP || (await import('node:os')).tmpdir() + '/stardust-factory-demo';
const frameDir = scratch + '/frames';
const mobile = process.argv.includes('--mobile');
const VIEW = mobile ? {width: 390, height: 844} : {width: 1440, height: 900};
const SCALE = mobile ? 3 : 2;
// Playback speed per labelled stretch. The crane takes 4.3 s per move in the product; we fast-forward the waits.
const FACTORS = {
  rest: {mp4: 1, gif: 3}, type: {mp4: 1.7, gif: 6}, crane: {mp4: 3, gif: 5.5}, read: {mp4: 1.5, gif: 2.5},
  proof: {mp4: 1.4, gif: 4}, hold: {mp4: 1, gif: 1.7}, wait: {mp4: 1.15, gif: 3.4}, beforehold: {mp4: 1, gif: 1.5}, afterhold: {mp4: 1, gif: 1.5}, video: {mp4: 1, gif: 1.5}, other: {mp4: 1.25, gif: 2.3}
};

// ---------- Deterministic "human" randomness ----------
let seed = 20261205;
const random = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// ---------- Page-side helpers: the cursor lives in the top layer so modal dialogs cannot cover it ----------
const pageInit = () => {
  const noise = [];
  window.__errors = noise;
  addEventListener('error', event => noise.push('error: ' + event.message));
  addEventListener('unhandledrejection', event => noise.push('rejection: ' + event.reason));
  // The Approve button closes the popup as the request leaves, as a person would expect after approving.
  document.addEventListener('click', event => {
    if (event.target.closest?.('#composer [value=approve]')) setTimeout(() => document.getElementById('task-popup').close(), 160);
  }, true);
  const build = () => {
    const root = document.createElement('div');
    root.setAttribute('popover', 'manual');
    root.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;margin:0;padding:0;border:0;background:transparent;' +
      'overflow:visible;pointer-events:none;color:transparent';
    root.innerHTML = '<div id="__cursor" style="position:absolute;left:0;top:0;will-change:transform;filter:drop-shadow(0 2px 3px rgba(0,0,0,.55));">' +
      (matchMedia('(pointer: coarse)').matches
        ? '<svg width="44" height="44" viewBox="0 0 44 44" style="margin:-19px 0 0 -19px"><circle cx="22" cy="22" r="14" fill="rgba(255,255,255,.4)" stroke="rgba(255,255,255,.9)" stroke-width="2"/></svg></div>'
        : '<svg width="24" height="30" viewBox="0 0 24 30"><path d="M3 2 L3 22 L8.2 17.4 L11.8 25.6 L15.4 24 L11.9 16 L19 15.6 Z" fill="#fff" stroke="#15131c" stroke-width="1.7" stroke-linejoin="round"/></svg></div>');
    document.body.append(root);
    const cursor = root.querySelector('#__cursor');
    let x = -50, y = -50;
    const promote = () => { try { root.hidePopover(); } catch {} try { root.showPopover(); } catch {} };
    const place = (nx, ny, scale = 1) => { x = nx; y = ny; cursor.style.transform = 'translate(' + (nx - 3) + 'px,' + (ny - 2) + 'px) scale(' + scale + ')'; };
    const showModal = HTMLDialogElement.prototype.showModal;
    HTMLDialogElement.prototype.showModal = function () { showModal.call(this); promote(); };
    promote();
    window.__c = {
      place: (nx, ny) => { place(nx, ny); promote(); },
      moveTo(tx, ty, ms) {
        const sx = x, sy = y, dist = Math.hypot(tx - sx, ty - sy);
        // A gentle arc, always bowing the same way for a given pair of points, like a wrist pivot.
        const bow = Math.min(60, dist * 0.12) * (tx > sx ? -1 : 1);
        const cx = (sx + tx) / 2 + (ty - sy) / (dist || 1) * bow * -1, cy = (sy + ty) / 2 + (tx - sx) / (dist || 1) * bow;
        promote();
        return new Promise(resolve => {
          const start = performance.now();
          const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
          const frame = now => {
            const t = Math.min(1, (now - start) / ms), e = ease(t);
            const px = (1 - e) * (1 - e) * sx + 2 * (1 - e) * e * cx + e * e * tx;
            const py = (1 - e) * (1 - e) * sy + 2 * (1 - e) * e * cy + e * e * ty;
            place(px, py);
            t < 1 ? requestAnimationFrame(frame) : resolve();
          };
          requestAnimationFrame(frame);
        });
      },
      press() {
        promote();
        place(x, y, 0.86);
        const ring = document.createElement('i');
        ring.style.cssText = 'position:absolute;left:' + (x - 20) + 'px;top:' + (y - 20) + 'px;width:40px;height:40px;border-radius:50%;' +
          'border:2px solid rgba(182,165,255,.95);background:rgba(182,165,255,.18);box-sizing:border-box;';
        root.append(ring);
        ring.animate([{transform: 'scale(.35)', opacity: 1}, {transform: 'scale(1.25)', opacity: 0}], {duration: 520, easing: 'ease-out'}).onfinish = () => ring.remove();
      },
      release() { place(x, y, 1); }
    };
  };
  if (document.body) build(); else document.addEventListener('DOMContentLoaded', build);
};

// ---------- ffmpeg ----------
function ffmpeg(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', ...args], {stdio: ['ignore', 'inherit', 'inherit']});
    child.on('exit', code => code ? reject(new Error('ffmpeg exited ' + code)) : resolve());
  });
}
const probe = file => new Promise(resolve => {
  const child = spawn(ffmpegPath, ['-i', file], {stdio: ['ignore', 'ignore', 'pipe']});
  let text = '';
  child.stderr.on('data', chunk => { text += chunk; });
  child.on('exit', () => resolve(text));
});

// ---------- Recording ----------
async function record() {
  await fs.rm(frameDir, {recursive: true, force: true});
  await fs.mkdir(frameDir, {recursive: true});
  const demo = createDemo();
  // A fixed port keeps the task link shown in the panel stable between recordings.
  await new Promise(resolve => demo.server.once('error', () => demo.server.listen(0, '127.0.0.1', resolve)).listen(4173, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + demo.server.address().port;
  const browser = await chromium.launch({channel: 'chrome', headless: true, args: ['--hide-scrollbars', '--autoplay-policy=no-user-gesture-required', '--font-render-hinting=none']});
  const context = await browser.newContext({viewport: VIEW, deviceScaleFactor: SCALE, timezoneId: DEMO_TIME_ZONE, locale: 'en-US',
    colorScheme: 'dark', isMobile: mobile, hasTouch: mobile});
  await context.addInitScript(pageInit);
  const page = await context.newPage();
  const problems = [];
  page.on('console', message => { if (['error', 'warning'].includes(message.type())) problems.push('console.' + message.type() + ': ' + message.text()); });
  page.on('pageerror', error => problems.push('pageerror: ' + error.message));
  // Playwright reports some POSTs as aborted even though the response arrived; only a request with no response is a problem.
  page.on('requestfailed', async request => {
    if (request.url().includes('/api/task-media') || await request.response().catch(() => null)) return;
    problems.push('requestfailed: ' + request.url() + ' ' + request.failure()?.errorText);
  });
  page.on('response', response => { if (response.status() >= 400) problems.push('http ' + response.status() + ': ' + response.url()); });

  // ----- screencast -----
  const cdp = await context.newCDPSession(page);
  const frames = [];
  let writing = Promise.resolve();
  cdp.on('Page.screencastFrame', ({data, metadata, sessionId}) => {
    const name = frameDir + '/' + String(frames.length).padStart(6, '0') + '.jpg';
    frames.push({t: metadata.timestamp, name});
    writing = writing.then(() => fs.writeFile(name, Buffer.from(data, 'base64')));
    cdp.send('Page.screencastFrameAck', {sessionId}).catch(() => {});
  });
  const marks = [];
  const now = () => Date.now() / 1000;
  const mark = name => marks.push({name, t: now()});
  const speeds = [];
  const withSpeed = async (label, work) => { const from = now(); await work(); speeds.push({from, to: now(), label}); };

  await page.goto(base + '/');
  await page.waitForFunction(selector => document.querySelector(selector), mobile ? '#floor .row' : '#columns .card');
  await page.waitForFunction(() => !document.getElementById('new-task').disabled);
  await page.evaluate(() => document.fonts.ready);
  await sleep(600);
  await page.evaluate(([x, y]) => window.__c.place(x, y), mobile ? [300, 700] : [1120, 640]);
  // Nothing needs review at rest, so the real UI's own panel toggle (P) keeps the board wide.
  if (!mobile) { await page.keyboard.press('p'); await sleep(300); }
  await cdp.send('Page.startScreencast', {format: 'jpeg', quality: 93, maxWidth: VIEW.width * SCALE, maxHeight: VIEW.height * SCALE, everyNthFrame: 2});
  const startedAt = now();

  // ----- actions -----
  const refresh = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const point = async (target, dx = 0, dy = 0) => {
    const box = await (typeof target === 'string' ? page.locator(target).first() : target).boundingBox();
    if (!box) throw new Error('No box for ' + target);
    return [box.x + box.width / 2 + dx, box.y + box.height / 2 + dy];
  };
  async function move(target, ms = 800, dx = 0, dy = 0) {
    const [x, y] = await point(target, dx, dy);
    await page.evaluate(([px, py, d]) => window.__c.moveTo(px, py, d), [x, y, ms]);
    await page.mouse.move(x, y);
    await sleep(70);
  }
  async function click(target, {ms = 800, dx = 0, dy = 0} = {}) {
    await move(target, ms, dx, dy);
    await page.evaluate(() => window.__c.press());
    await page.mouse.down();
    await sleep(70);
    await page.mouse.up();
    await page.evaluate(() => window.__c.release());
  }
  // Typed inside the page so the rhythm is not stretched by DevTools round trips while the screencast runs.
  async function type(text) {
    const delays = [...text].map(char => (char === ' ' ? 60 : 24) + random() * 22);
    await page.evaluate(async ([text, delays]) => {
      const field = document.activeElement;
      for (let i = 0; i < text.length; i++) {
        document.execCommand('insertText', false, text[i]);
        await new Promise(resolve => setTimeout(resolve, delays[i]));
      }
    }, [text, delays]);
  }
  const cards = () => page.locator('#columns .card');
  const landed = (column, text) => page.waitForFunction(([c, t]) => {
    const card = [...document.querySelectorAll('#columns .column')[c]?.querySelectorAll('.card') || []].find(node => node.textContent.includes(t));
    return card && !card.classList.contains('lifted');
  }, [column, text], {timeout: 15000, polling: 100}).catch(async error => {
    await page.screenshot({path: scratch + '/failure.png'});
    console.error(await page.evaluate(() => [...document.querySelectorAll('#columns .column')].map(c => c.innerText.replace(/\n+/g, ' | ')).join('\n')));
    throw error;
  });
  const TITLE = 'One Connect button per app on the connect screen';
  const heroCard = () => page.locator('#columns .card', {hasText: TITLE});

  const stepTo = async scene => { await fetch(base + '/__demo/goto?scene=' + scene); await refresh(); };
  const rowFor = text => page.locator('#floor .row', {hasText: text});

  async function mobileFlow() {
    mark('rest');
    await withSpeed('rest', () => sleep(1400));
    mark('type');
    await click('#fab', {ms: 700});
    await page.waitForFunction(() => document.getElementById('task-dialog').open);
    await sleep(500);
    await withSpeed('type', () => type(TITLE));
    await sleep(350);
    await click('#task-projects button:has-text("Spaces")', {ms: 500});
    await sleep(300);
    await click('#task-form [type=submit]', {ms: 500});
    await page.waitForFunction(() => !document.getElementById('task-dialog').open);
    mark('queued');
    await withSpeed('wait', () => sleep(1300));
    mark('building');
    await stepTo('building');
    await withSpeed('wait', () => sleep(1700));
    mark('review');
    await stepTo('review');
    await withSpeed('wait', () => sleep(1700));
    mark('needs');
    await stepTo('needs');
    await withSpeed('wait', () => sleep(1500));
    mark('open');
    await click(rowFor('One Connect'), {ms: 800});
    await page.waitForFunction(() => document.getElementById('detail-sheet').open);
    await withSpeed('read', () => sleep(1100));
    await page.evaluate(() => document.getElementById('sheet-body').scrollTo({top: 9999, behavior: 'smooth'}));
    await sleep(600);
    mark('proof');
    await click('#sheet-body .sides button[data-side=before]', {ms: 600});
    await withSpeed('beforehold', () => sleep(1200));
    await click('#sheet-body .sides button[data-side=after]', {ms: 550});
    await withSpeed('afterhold', () => sleep(1500));
    await page.evaluate(() => document.querySelector('#sheet-body .stage-thumbs').scrollIntoView({block: 'end', behavior: 'smooth'}));
    await sleep(500);
    await click('#sheet-body .stage-thumbs button >> nth=1', {ms: 550});
    await page.waitForSelector('#sheet-body .stage-main video', {state: 'attached'});
    await page.evaluate(() => { const v = document.querySelector('.stage-main video'); v.muted = true; return v.play().catch(() => {}); });
    await withSpeed('video', () => sleep(1500));
    await sleep(300);
    mark('approve');
    await click('#sheet-actions .btn.primary', {ms: 700});
    // The sheet slides away and the next review slides in, as on a real phone; close it to return to the floor.
    // With nothing else to review the sheet slides away by itself; otherwise close it to return to the floor.
    await withSpeed('wait', () => sleep(900));
    const closed = () => page.waitForFunction(() => !document.getElementById('detail-sheet').open, null, {timeout: 1500});
    await closed().catch(async () => { await click('#detail-sheet .sheet-close', {ms: 600}); await closed(); });
    await sleep(1000);
    mark('merge');
    await stepTo('merge');
    await sleep(1500);
    mark('done');
    await stepTo('done');
    await sleep(1000);
    await page.evaluate(() => window.scrollTo({top: 9999, behavior: 'smooth'}));
    await sleep(1800);
  }

  if (mobile) {
    await mobileFlow();
  } else {
    // a. rest
    const FAST_CRANE = 'crane';
    mark('rest');
    await withSpeed('rest', () => sleep(1400));

    // b. type a request
    mark('type');
    await click('#new-task', {ms: 650});
    await page.waitForSelector('#task-dialog[open]');
    await sleep(220);
    await withSpeed('type', () => type(TITLE));
    await sleep(250);
    await click('#task-projects button:has-text("Spaces")', {ms: 480});
    await sleep(220);
    await click('#task-form [type=submit]', {ms: 480});
    await page.waitForFunction(() => !document.getElementById('task-dialog').open);
    await page.waitForSelector('#columns .column:nth-child(1) .card:has-text("One Connect")');
    mark('queued');
    await sleep(750);
    await page.evaluate(() => window.__c.moveTo(600, 520, 900));

    // c. building, then second-agent review, then needs you
    mark('building');
    await withSpeed(FAST_CRANE, async () => {
      await stepTo('building');
      await landed(1, 'One Connect');
    });
    await sleep(1300);
    mark('review');
    await stepTo('review');
    await sleep(1700);
    mark('needs');
    await withSpeed(FAST_CRANE, async () => {
      await stepTo('needs');
      await landed(2, 'One Connect');
    });
    await sleep(500);

    // d. open the card and look at the proof
    mark('open');
    // Nothing else needs review, so the chip opens the panel straight onto the hero's review.
    await click('#chips .chip:has-text("need you")', {ms: 900});
    await page.waitForSelector('#panel-body .proof-stage');
    await withSpeed('read', () => sleep(1000));
    mark('proof');
    // Proof is shown large in the sidebar: Before, then After, then the recording, all in place.
    await page.evaluate(() => document.querySelector('#panel-body').scrollTo({top: 9999, behavior: 'smooth'}));
    await sleep(600);
    await withSpeed('proof', () => click('#panel-body .sides button[data-side=before]', {ms: 650}));
    await withSpeed('beforehold', () => sleep(1200));
    await withSpeed('proof', () => click('#panel-body .sides button[data-side=after]', {ms: 600}));
    await withSpeed('afterhold', () => sleep(1500));
    await page.evaluate(() => document.querySelector('#panel-body .stage-thumbs').scrollIntoView({block: 'end', behavior: 'smooth'}));
    await sleep(500);
    await withSpeed('proof', () => click('#panel-body .stage-thumbs button >> nth=1', {ms: 600}));
    await page.waitForSelector('#panel-body .stage-main video', {state: 'attached', timeout: 5000}).catch(async e => { await page.screenshot({path: scratch + '/failure.png'}); throw e; });
    await page.evaluate(() => { const v = document.querySelector('.stage-main video'); v.muted = true; return v.play().catch(() => {}); });
    await withSpeed('video', () => sleep(1500));

    // e. approve
    mark('approve');
    await click('#composer [value=approve]', {ms: 800});
    await withSpeed(FAST_CRANE, async () => {
      await landed(3, 'One Connect');
    });
    await sleep(500);
    await stepTo('merge');
    await sleep(900);
    mark('done');
    await withSpeed(FAST_CRANE, async () => {
      await stepTo('done');
      await landed(4, 'One Connect');
    });
    await page.evaluate(() => window.__c.moveTo(610, 620, 900));
    await withSpeed('hold', () => sleep(1700));
  }
  mark('end');
  const endedAt = now();
  await cdp.send('Page.stopScreencast');
  await sleep(300);
  await writing;
  const errors = await page.evaluate(() => window.__errors);
  await browser.close();
  demo.server.close();
  return {frames, marks, speeds, startedAt, endedAt, problems: [...problems, ...errors]};
}

// ---------- Rendering ----------
async function listFile(recording, kind, trims) {
  const {frames, speeds, startedAt, endedAt} = recording;
  const lines = [];
  const lo = trims?.from ?? startedAt, hi = trims?.to ?? endedAt;
  const factorAt = t => FACTORS[speeds.find(s => t >= s.from && t < s.to)?.label]?.[kind] ?? FACTORS.other[kind];
  let total = 0;
  frames.forEach((frame, i) => {
    const next = frames[i + 1]?.t ?? endedAt;
    const a = Math.max(frame.t, lo), b = Math.min(next, hi);
    if (b <= a) return;
    // Slow-motion factors apply per frame; a frame never spans two regimes by more than a few ms.
    const duration = (b - a) / factorAt(frame.t);
    total += duration;
    lines.push("file '" + frame.name + "'", 'duration ' + duration.toFixed(5));
  });
  const last = frames.findLast(frame => frame.t < hi);
  lines.push("file '" + (last || frames.at(-1)).name + "'");
  const file = scratch + '/list-' + kind + '.txt';
  await fs.writeFile(file, lines.join('\n'));
  return {file, total};
}

async function render(recording) {
  await fs.mkdir(assets, {recursive: true});
  const suffix = mobile ? '-mobile' : '';
  const mp4 = assets + 'demo' + suffix + '.mp4';
  const width = VIEW.width * (mobile ? 2 : 1), height = VIEW.height * (mobile ? 2 : 1);
  const full = await listFile(recording, 'mp4');
  await ffmpeg(['-f', 'concat', '-safe', '0', '-i', full.file, '-vf',
    'fps=30,scale=' + width + ':' + height + ':flags=lanczos+accurate_rnd+full_chroma_int:out_color_matrix=bt709:out_range=tv,format=yuv420p',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', mobile ? '20' : '19', '-profile:v', 'high', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-r', '30', '-movflags', '+faststart', mp4]);
  console.log('mp4', mp4, full.total.toFixed(1) + 's');
  const gif = assets + (mobile ? 'demo-mobile.gif' : 'demo.gif');
  const list = await listFile(recording, 'gif');
  const palette = scratch + '/palette.png';
  const scaleFilter = mobile ? 'fps=12,scale=360:-2:flags=lanczos' : 'fps=13,scale=1200:-1:flags=lanczos';
  await ffmpeg(['-f', 'concat', '-safe', '0', '-i', list.file, '-vf', scaleFilter + ',palettegen=stats_mode=diff:max_colors=256', palette]);
  await ffmpeg(['-f', 'concat', '-safe', '0', '-i', list.file, '-i', palette, '-lavfi',
    scaleFilter + '[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle', '-loop', '0', gif]);
  console.log('gif', gif, list.total.toFixed(1) + 's');
}

const renderOnly = process.argv.includes('--render');
const recording = renderOnly ? JSON.parse(await fs.readFile(scratch + (mobile ? '/recording-mobile.json' : '/recording.json'), 'utf8')) : await record();
if (!renderOnly) await fs.writeFile(scratch + (mobile ? '/recording-mobile.json' : '/recording.json'), JSON.stringify(recording, null, 1));
console.log('frames', recording.frames.length, 'duration', (recording.endedAt - recording.startedAt).toFixed(1) + 's');
console.log(recording.problems.length ? 'PAGE PROBLEMS:\n' + recording.problems.join('\n') : 'No page errors or warnings.');
await render(recording);
