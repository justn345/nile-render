// Edits finished MP4s with FFmpeg for Nile Motion's MCP: trim, cut, join, fit, remove silence,
// lower music under the voice, even out loudness and overlay a logo. The job file comes from job.mjs --edit;
// it lists the source videos (Nile Motion's own storage only) and the steps, applied in order.
// Usage: node edit.mjs edit-job.json out.mp4
import fs from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";

const [jobFile, outFile] = process.argv.slice(2);
if (!jobFile || !outFile) throw new Error("Usage: node edit.mjs edit-job.json out.mp4");
const spec = JSON.parse(fs.readFileSync(jobFile, "utf8"));
const LOCAL = process.env.EDIT_LOCAL === "1";
const ff = (args) => execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args], { stdio: ["ignore", "inherit", "inherit"] });
const probe = (f) => {
  const j = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", f]).toString());
  const v = j.streams.find((s) => s.codec_type === "video");
  return { duration: Number(j.format.duration) || 0, width: v?.width ?? 0, height: v?.height ?? 0, audio: j.streams.some((s) => s.codec_type === "audio") };
};
const num = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);

async function fetchTo(src, file) {
  if (LOCAL && !/^https?:/.test(src)) return fs.copyFileSync(src, file);
  const u = new URL(src);
  if (u.protocol !== "https:" || !u.hostname.endsWith(".public.blob.vercel-storage.com")) throw new Error("Refusing a video from outside Nile Motion's storage.");
  const r = await fetch(u);
  if (!r.ok) throw new Error(`Could not fetch a source video (${r.status}).`);
  fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
}
function dataFile(dataUrl, name) {
  const m = /^data:([\w/+.-]+);base64,(.+)$/.exec(String(dataUrl || ""));
  if (!m) throw new Error(`The ${name} file is missing.`);
  const ext = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/svg+xml": "svg", "audio/mpeg": "mp3", "audio/webm": "webm", "audio/ogg": "ogg", "audio/wav": "wav", "audio/mp4": "m4a" }[m[1]];
  if (!ext) throw new Error(`The ${name} file type isn't supported.`);
  const f = `${name}.${ext}`;
  fs.writeFileSync(f, Buffer.from(m[2], "base64"));
  return f;
}
// Every step writes a fresh file with sound, so the next step can rely on an audio stream.
const AUDIO_OUT = ["-c:a", "aac", "-b:a", "160k"];
const VIDEO_OUT = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart"];
function withSound(file) {
  if (probe(file).audio) return file;
  const out = `s-${file}`;
  ff(["-i", file, "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-shortest", "-c:v", "copy", ...AUDIO_OUT, out]);
  return out;
}

const sources = (spec.sources || []).slice(0, 20);
if (!sources.length) throw new Error("No source video.");
const files = [];
for (const [i, s] of sources.entries()) {
  const f = `src${i}.mp4`;
  await fetchTo(s, f);
  files.push(withSound(f));
}
let cur = files[0];
let n = 0;
const next = () => `step${++n}.mp4`;

for (const op of (spec.ops || []).slice(0, 12)) {
  const info = probe(cur);
  const out = next();
  switch (op.type) {
    case "trim": {
      const a = num(op.start, 0, info.duration, 0);
      const b = num(op.end, a + 0.1, info.duration, info.duration);
      ff(["-ss", String(a), "-to", String(b), "-i", cur, ...VIDEO_OUT, ...AUDIO_OUT, out]);
      break;
    }
    case "cut": {
      const a = num(op.from, 0, info.duration, 0);
      const b = num(op.to, a, info.duration, a);
      if (b - a < 0.05) throw new Error("cut needs a 'to' later than 'from'.");
      const f = `[0:v]trim=0:${a},setpts=PTS-STARTPTS[v0];[0:a]atrim=0:${a},asetpts=PTS-STARTPTS[a0];[0:v]trim=${b},setpts=PTS-STARTPTS[v1];[0:a]atrim=${b},asetpts=PTS-STARTPTS[a1];[v0][a0][v1][a1]concat=n=2:v=1:a=1[v][a]`;
      ff(["-i", cur, "-filter_complex", f, "-map", "[v]", "-map", "[a]", ...VIDEO_OUT, ...AUDIO_OUT, out]);
      break;
    }
    case "join": {
      // Joins every source in order (the first is the current video). Others are scaled to the first one's frame.
      const { width: w, height: h } = info;
      const all = [cur, ...files.slice(1)];
      const parts = all.map((_, i) => `[${i}:v]scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30[v${i}];[${i}:a]aresample=48000[a${i}]`).join(";");
      const f = `${parts};${all.map((_, i) => `[v${i}][a${i}]`).join("")}concat=n=${all.length}:v=1:a=1[v][a]`;
      ff([...all.flatMap((x) => ["-i", x]), "-filter_complex", f, "-map", "[v]", "-map", "[a]", ...VIDEO_OUT, ...AUDIO_OUT, out]);
      break;
    }
    case "fit": {
      const size = { "9:16": [1080, 1920], "16:9": [1920, 1080], "1:1": [1080, 1080], "4:5": [1080, 1350] }[op.format];
      if (!size) throw new Error("fit needs a format: 9:16, 16:9, 1:1 or 4:5.");
      const [w, h] = size;
      const pad = String(op.background || "0e1a2b").replace(/[^0-9a-fA-F]/g, "").slice(0, 6) || "0e1a2b";
      const vf = op.mode === "crop" ? `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1` : `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=0x${pad},setsar=1`;
      ff(["-i", cur, "-vf", vf, ...VIDEO_OUT, "-c:a", "copy", out]);
      break;
    }
    case "remove_silence": {
      // Finds quiet stretches longer than min seconds and cuts them out of both picture and sound.
      const db = num(op.threshold_db, -70, -20, -40);
      const min = num(op.min_seconds, 0.3, 10, 0.8);
      const log = spawnSync("ffmpeg", ["-hide_banner", "-i", cur, "-af", `silencedetect=noise=${db}dB:d=${min}`, "-f", "null", "-"], { encoding: "utf8" }).stderr || "";
      const starts = [...log.matchAll(/silence_start: ([\d.]+)/g)].map((m) => Number(m[1]));
      const ends = [...log.matchAll(/silence_end: ([\d.]+)/g)].map((m) => Number(m[1]));
      const keep = [];
      let t = 0;
      const pad = 0.15;
      starts.forEach((s, i) => {
        const e = ends[i] ?? info.duration;
        if (s + pad > t) keep.push([t, s + pad]);
        t = Math.max(t, e - pad);
      });
      if (t < info.duration) keep.push([t, info.duration]);
      if (keep.length <= 1) {
        fs.copyFileSync(cur, out);
        console.log("No long silences found.");
        break;
      }
      const sel = keep.map(([a, b]) => `between(t,${a.toFixed(3)},${b.toFixed(3)})`).join("+");
      ff(["-i", cur, "-vf", `select='${sel}',setpts=N/FRAME_RATE/TB`, "-af", `aselect='${sel}',asetpts=N/SR/TB`, ...VIDEO_OUT, ...AUDIO_OUT, out]);
      console.log(`Cut ${starts.length} silences.`);
      break;
    }
    case "duck_music": {
      // Lays music under the video's sound and lowers it whenever someone speaks.
      const music = dataFile(spec.files?.[op.music], "music");
      const vol = num(op.volume, 0.05, 1, 0.35);
      const f = `[1:a]aloop=loop=-1:size=2e9,volume=${vol},aresample=48000[m];[0:a]aresample=48000,asplit=2[v][key];[m][key]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=400[d];[v][d]amix=inputs=2:duration=first:normalize=0[a]`;
      ff(["-i", cur, "-i", music, "-filter_complex", f, "-map", "0:v", "-map", "[a]", "-c:v", "copy", ...AUDIO_OUT, "-shortest", out]);
      break;
    }
    case "normalize_loudness": {
      // YouTube and TikTok play at about -14 LUFS.
      const target = num(op.lufs, -24, -9, -14);
      ff(["-i", cur, "-af", `loudnorm=I=${target}:TP=-1.5:LRA=11`, "-c:v", "copy", ...AUDIO_OUT, "-ar", "48000", out]);
      break;
    }
    case "overlay": {
      const img = dataFile(spec.files?.[op.image], "overlay");
      const scale = num(op.width_percent, 3, 60, 14) / 100;
      const m = 40;
      const pos = { "top-left": [`${m}`, `${m}`], "top-right": [`W-w-${m}`, `${m}`], "bottom-left": [`${m}`, `H-h-${m}`], "bottom-right": [`W-w-${m}`, `H-h-${m}`], center: ["(W-w)/2", "(H-h)/2"] }[op.position || "top-right"] || [`W-w-${m}`, `${m}`];
      const a = num(op.start, 0, info.duration, 0);
      const b = num(op.end, a, info.duration, info.duration);
      const opacity = num(op.opacity, 0.1, 1, 0.9);
      const f = `[1:v]format=rgba,colorchannelmixer=aa=${opacity},scale=${Math.round(info.width * scale)}:-1[o];[0:v][o]overlay=${pos[0]}:${pos[1]}:enable='between(t,${a},${b})'[v]`;
      ff(["-i", cur, "-loop", "1", "-i", img, "-filter_complex", f, "-map", "[v]", "-map", "0:a", ...VIDEO_OUT, "-c:a", "copy", "-shortest", out]);
      break;
    }
    default:
      throw new Error(`Unknown step: ${op.type}`);
  }
  cur = out;
}
fs.copyFileSync(cur, outFile);
const fin = probe(outFile);
console.log(`Edited: ${fin.duration.toFixed(1)} s, ${fin.width}x${fin.height}.`);
