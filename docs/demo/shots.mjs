// Static README screenshots: usage.png, velocity.png, routing.png (rich fixture history) and phone.png (the demo board on a phone).
//   npm run shots
import {chromium} from 'playwright-core';
import ffmpegPath from 'ffmpeg-static';
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createDemo} from './server.mjs';
import {DEMO_TIME_ZONE} from './fixtures.mjs';

const assets = fileURLToPath(new URL('../assets/', import.meta.url));
const scratch = process.env.DEMO_TMP || (await import('node:os')).tmpdir() + '/stardust-factory-demo';
await fs.mkdir(scratch, {recursive: true});
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const ffmpeg = args => new Promise((resolve, reject) => {
  const child = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', ...args], {stdio: ['ignore', 'inherit', 'inherit']});
  child.on('exit', code => code ? reject(new Error('ffmpeg ' + code)) : resolve());
});
// Downscale with lanczos; quantize only if the plain PNG is too heavy.
async function finish(raw, name, width) {
  const out = assets + name;
  await ffmpeg(['-i', raw, '-vf', 'scale=' + width + ':-2:flags=lanczos', '-frames:v', '1', out]);
  if ((await fs.stat(out)).size > 600 * 1024) {
    await ffmpeg(['-i', raw, '-vf', 'scale=' + width + ':-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=256:stats_mode=full[p];[b][p]paletteuse=dither=none', '-frames:v', '1', out]);
  }
  console.log(name, (await fs.stat(out)).size, 'bytes');
}

const browser = await chromium.launch({channel: 'chrome', headless: true, args: ['--hide-scrollbars', '--font-render-hinting=none']});
async function open(options, rich, mobile) {
  const demo = createDemo({rich});
  await new Promise(resolve => demo.server.once('error', () => demo.server.listen(0, '127.0.0.1', resolve)).listen(4177, '127.0.0.1', resolve));
  const context = await browser.newContext({...options, timezoneId: DEMO_TIME_ZONE, locale: 'en-US', colorScheme: 'dark'});
  const page = await context.newPage();
  const problems = [];
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) problems.push(m.text()); });
  page.on('pageerror', e => problems.push(e.message));
  await page.goto('http://127.0.0.1:' + demo.server.address().port + '/');
  await page.waitForFunction(sel => document.querySelector(sel), mobile ? '#floor .row' : '#columns .card');
  await page.evaluate(() => document.fonts.ready);
  await sleep(700);
  return {demo, page, context, problems};
}

// Desktop insight views
{
  const {demo, page, context, problems} = await open({viewport: {width: 1440, height: 900}, deviceScaleFactor: 2}, true, false);
  await page.keyboard.press('p');
  await sleep(400);
  for (const [key, name] of [['t', 'usage.png'], ['v', 'velocity.png'], ['m', 'routing.png']]) {
    await page.keyboard.press(key);
    await page.waitForSelector('#insights[open]');
    await sleep(900);
    const raw = scratch + '/raw-' + name;
    await page.screenshot({path: raw});
    await finish(raw, name, 1600);
    await page.keyboard.press('Escape');
    await sleep(400);
  }
  console.log(problems.length ? 'PROBLEMS ' + problems.join('\n') : 'desktop clean');
  await context.close();
  demo.server.close();
}

// Phone board with a task waiting in Needs you
{
  const {demo, page, context, problems} = await open({viewport: {width: 390, height: 844}, deviceScaleFactor: 3, isMobile: true, hasTouch: true}, false, true);
  const base = 'http://127.0.0.1:' + demo.server.address().port;
  await fetch(base + '/__demo/goto?scene=needs');
  const hero = demo.board().tasks.find(task => task.title.startsWith('One Connect'));
  hero.updatedAt = new Date(Date.now() - 9 * 60000).toISOString();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForSelector('#floor .row:has-text("One Connect")');
  await sleep(1200);
  const raw = scratch + '/raw-phone.png';
  // Cut at the end of the Merging group so no card is half-shown and the + button is out of frame.
  const bottom = await page.evaluate(() => document.querySelector('#floor .row.merging').getBoundingClientRect().bottom);
  await page.screenshot({path: raw, clip: {x: 0, y: 0, width: 390, height: Math.ceil(bottom) + 18}});
  await finish(raw, 'phone.png', 780);
  console.log(problems.length ? 'PROBLEMS ' + problems.join('\n') : 'phone clean');
  await context.close();
  demo.server.close();
}
await browser.close();
