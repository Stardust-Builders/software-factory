// Renders connect-before.png, connect-after.png, connect-after.mp4 into ../media.
import { chromium } from "playwright-core";
import ffmpegPath from "ffmpeg-static";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const media = join(here, "..", "media");
const tmp = process.env.PROOF_TMP || join(process.env.TMPDIR || "/tmp", "proof-frames");
const url = (f) => { const [p, h] = f.split("#"); return pathToFileURL(join(here, p)).href + (h ? "#" + h : ""); };
const FPS = 30;
mkdirSync(media, { recursive: true });
rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });

const browser = await chromium.launch({ channel: "chrome" });
const shot = async (file, out, scale = 2) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: scale });
  const page = await ctx.newPage();
  await page.goto(url(file));
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(media, out) });
  await ctx.close();
};
await shot("before.html", "connect-before.png");
await shot("after.html#still", "connect-after.png");

// Video: deterministic fixed-timestep capture at 1x (1440x900), so the file stays small and crisp.
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
await page.goto(url("after.html"));
await page.evaluate(() => document.fonts.ready);
const total = await page.evaluate(() => window.TOTAL);
const n = Math.round((total / 1000) * FPS);
for (let i = 0; i < n; i++) {
  await page.evaluate((t) => window.setTime(t), (i * 1000) / FPS);
  await page.screenshot({ path: join(tmp, `f${String(i).padStart(4, "0")}.png`) });
}
await ctx.close();
await browser.close();

const run = (args) => {
  const r = spawnSync(ffmpegPath, ["-y", "-loglevel", "error", ...args], { stdio: "inherit" });
  if (r.status) throw new Error("ffmpeg failed");
};
const inp = ["-framerate", String(FPS), "-i", join(tmp, "f%04d.png")];
run([...inp, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-preset", "slow", "-r", String(FPS), "-movflags", "+faststart", join(media, "connect-after.mp4")]);
for (const f of ["connect-before.png", "connect-after.png", "connect-after.mp4"]) console.log(f, statSync(join(media, f)).size);
