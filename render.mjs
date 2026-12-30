// Nile Motion renderer: opens a video file in headless Chrome, steps the timeline frame by frame,
// and pipes every frame into FFmpeg to make an MP4.
// Usage: node render.mjs <video.html> <out.mp4> [--fps 30] [--quality 18] [--part 0 --parts 4 (silent piece)] [--audio-only]
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const [input, output = "out.mp4", ...rest] = process.argv.slice(2);
if (!input) {
  console.error("Usage: node render.mjs <video.html> <out.mp4> [--fps 30] [--quality 18]");
  process.exit(1);
}
const opt = (name, d) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? Number(rest[i + 1]) : d;
};
const fps = Math.min(60, Math.max(12, opt("fps", 30)));
const crf = Math.min(30, Math.max(12, opt("quality", 18)));
// Long videos are cut into pieces that render at the same time on separate machines.
const parts = Math.min(60, Math.max(1, opt("parts", 1)));
const part = Math.min(parts - 1, Math.max(0, opt("part", 0)));
const audioOnly = rest.includes("--audio-only");
// Quick looks: --scale 0.5 makes a half-size draft; --stills "1,4.5,9" saves PNG pictures at those seconds instead of a video.
const scale = Math.min(1, Math.max(0.25, opt("scale", 1) || 1));
const stillsArg = (() => {
  const i = rest.indexOf("--stills");
  return i >= 0 ? String(rest[i + 1] || "") : "";
})();
const stillTimes = stillsArg
  .split(",")
  .map((x) => Number(x.trim()))
  .filter((x) => Number.isFinite(x) && x >= 0)
  .slice(0, 12);

// The same runtime the app's preview uses, so the render matches what you saw.
const appRuntime = path.join(here, "..", "src", "lib", "runtime.ts");
const runtime = fs.existsSync(appRuntime)
  ? (() => {
      const src = fs.readFileSync(appRuntime, "utf8");
      return src.slice(src.indexOf("String.raw`") + 11, src.lastIndexOf("`;"));
    })()
  : fs.readFileSync(path.join(here, "runtime.js"), "utf8");
const gsapPath = [path.join(here, "node_modules/gsap/dist/gsap.min.js"), path.join(here, "../public/vendor/gsap.min.js")].find((p) => fs.existsSync(p));
const gsap = fs.readFileSync(gsapPath, "utf8");

let html = fs.readFileSync(input, "utf8");
html = html.replace(/<script\b[^>]*src=["'][^"']*gsap[^"']*["'][^>]*>\s*<\/script>/gi, () => `<script>${gsap}</script>`);
if (!/window\.__timelines\s*=\s*window\.__timelines/.test(html)) html = html.replace(/<head([^>]*)>/i, (_m, a) => `<head${a}><script>window.__timelines = window.__timelines || {};</script>`);
html = html.replace(/<\/body>(?![\s\S]*<\/body>)/i, () => `<script>${runtime}</script></body>`);

const rootTag = html.match(/<[^>]+data-composition-id=["']main["'][^>]*>/i)?.[0] ?? "";
const width = Number(rootTag.match(/data-width=["'](\d+)/)?.[1] ?? 1920);
const height = Number(rootTag.match(/data-height=["'](\d+)/)?.[1] ?? 1080);
const duration = Number(rootTag.match(/data-duration=["']([\d.]+)/)?.[1] ?? 0);
if (!duration) throw new Error("The video has no data-duration on its root.");
const frames = Math.round(duration * fps);
const firstFrame = Math.round((part * frames) / parts);
const lastFrame = Math.round(((part + 1) * frames) / parts);

// Audio clips (voiceover, sound effects) are mixed in after the picture.
const audioClips = [];
for (const tag of html.match(/<audio\b[^>]*>/gi) ?? []) {
  const attr = (n) => tag.match(new RegExp(`${n}=["']([^"']*)["']`, "i"))?.[1];
  const src = attr("src");
  if (!src) continue;
  const start = Number(attr("data-start") ?? 0) || 0;
  const vol = Number(attr("data-volume") ?? 1);
  const dur = Number(attr("data-duration") ?? duration - start) || duration - start;
  let file = src;
  if (src.startsWith("data:")) {
    file = path.join(path.dirname(path.resolve(output)), `.nile-audio-${audioClips.length}-${Date.now()}.mp3`);
    fs.writeFileSync(file, Buffer.from(src.slice(src.indexOf(",") + 1), "base64"));
  } else if (!/^https:\/\//.test(src)) continue;
  audioClips.push({ file, start, vol: Number.isFinite(vol) ? vol : 1, dur });
}

function mixAudio(videoIn, out) {
  // Lays every clip on one track; with no picture it makes a plain audio file of the whole video.
  const inputs = videoIn ? ["-i", videoIn] : ["-f", "lavfi", "-t", String(duration), "-i", "anullsrc=r=48000:cl=stereo"];
  const parts = [];
  audioClips.forEach((c, i) => {
    inputs.push("-i", c.file);
    const ms = Math.round(c.start * 1000);
    parts.push(`[${i + 1}:a]atrim=0:${c.dur.toFixed(3)},adelay=${ms}:all=1,volume=${c.vol}[a${i}]`);
  });
  const base = videoIn ? "" : "[0:a]";
  const n = audioClips.length + (videoIn ? 0 : 1);
  const mix = `${parts.join(";")}${parts.length ? ";" : ""}${base}${audioClips.map((_, i) => `[a${i}]`).join("")}amix=inputs=${n}:normalize=0:duration=longest,apad[aout]`;
  const maps = videoIn ? ["-map", "0:v", "-map", "[aout]", "-c:v", "copy"] : ["-map", "[aout]"];
  return new Promise((res, rej) => {
    const mux = spawn("ffmpeg", ["-y", "-loglevel", "error", ...inputs, "-filter_complex", mix, ...maps, "-c:a", "aac", "-b:a", "192k", "-t", String(duration), "-movflags", "+faststart", path.resolve(out)], { stdio: "inherit" });
    mux.on("close", (c) => (c === 0 ? res() : rej(new Error(`audio mix failed (${c})`))));
  });
}
const cleanAudio = () => {
  for (const c of audioClips) if (c.file.includes(".nile-audio-")) fs.rmSync(c.file, { force: true });
};
if (audioOnly) {
  await mixAudio(null, output);
  cleanAudio();
  console.log(`Audio track made (${audioClips.length} clip(s), ${duration}s).`);
  process.exit(0);
}
const silent = parts > 1;

const tmp = path.join(path.dirname(path.resolve(output)), `.nile-render-${Date.now()}.html`);
fs.writeFileSync(tmp, html);

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--hide-scrollbars", "--font-render-hinting=none"] });
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
// 3D frames drawn without a graphics card can take many seconds each; don't give up on a slow frame.
page.setDefaultTimeout(240000);
page.on("pageerror", (e) => console.error("page error:", e.message));
await page.goto(`file://${tmp}`, { waitUntil: "load", timeout: 120000 });
await page.waitForFunction(() => typeof window.__nileSeek === "function", null, { timeout: 60000 });
await page.evaluate(() => document.fonts.ready);
await page.waitForFunction(() => !(window.__nile3dPending > 0), null, { timeout: 120000 });

if (stillsArg) {
  const shots = [];
  for (const t of stillTimes.length ? stillTimes : [0]) {
    const at = Math.min(Math.max(0, t), Math.max(0, duration - 1 / fps));
    await page.evaluate((x) => window.__nileSeek(x), at);
    await page.waitForFunction(() => !(window.__nile3dPending > 0), null, { timeout: 30000 }).catch(() => {});
    const png = await page.screenshot({ type: "png", animations: "disabled", caret: "hide" });
    shots.push({ at: Math.round(at * 100) / 100, png: png.toString("base64") });
  }
  await browser.close();
  fs.rmSync(tmp, { force: true });
  cleanAudio();
  fs.writeFileSync(output, JSON.stringify({ width: Math.round(width * scale), height: Math.round(height * scale), duration, stills: shots }));
  console.log(`Saved ${shots.length} still picture(s) at ${Math.round(width * scale)}x${Math.round(height * scale)}.`);
  process.exit(0);
}

const videoOut = audioClips.length && !silent ? path.resolve(output) + ".video.mp4" : path.resolve(output);

// Drafts (half size) grab JPEG frames and encode fast: about twice as quick, and nobody judges a draft's fine detail.
const draft = scale < 1;
const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(fps), "-c:v", draft ? "mjpeg" : "png", "-i", "-", "-c:v", "libx264", "-preset", draft ? "veryfast" : "medium", "-crf", String(draft ? 23 : crf), "-pix_fmt", "yuv420p", "-movflags", "+faststart", videoOut], { stdio: ["pipe", "inherit", "inherit"] });
const done = new Promise((res, rej) => ff.on("close", (c) => (c === 0 ? res() : rej(new Error(`ffmpeg exited ${c}`)))));

const t0 = Date.now();
for (let i = firstFrame; i < lastFrame; i++) {
  await page.evaluate((t) => window.__nileSeek(t), i / fps);
  let png;
  for (let k = 0; ; k++) {
    try {
      png = await page.screenshot(draft ? { type: "jpeg", quality: 85, animations: "disabled", caret: "hide" } : { type: "png", animations: "disabled", caret: "hide" });
      break;
    } catch (e) {
      if (k >= 2) throw e;
      console.error(`frame ${i}: ${e.message.split("\n")[0]} (trying again)`);
    }
  }
  if (!ff.stdin.write(png)) await new Promise((r) => ff.stdin.once("drain", r));
  if (i % fps === 0) process.stdout.write(`\rframe ${i - firstFrame}/${lastFrame - firstFrame}`);
}
ff.stdin.end();
await done;
await browser.close();
fs.rmSync(tmp, { force: true });

if (audioClips.length && !silent) {
  await mixAudio(videoOut, output);
  fs.rmSync(videoOut, { force: true });
  console.log(`Mixed ${audioClips.length} audio clip(s).`);
}
cleanAudio();
console.log(`\nRendered ${lastFrame - firstFrame} frames (${duration}s, ${width}x${height} @ ${fps}fps) in ${((Date.now() - t0) / 1000).toFixed(1)}s -> ${output}`);
