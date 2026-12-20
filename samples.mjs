// Builds the job for the voice samples: one short line per free English voice and per preset voice.
import fs from "node:fs";
const ids = "af_alloy af_aoede af_bella af_heart af_jessica af_kore af_nicole af_nova af_river af_sarah af_sky am_adam am_echo am_eric am_fenrir am_liam am_michael am_onyx am_puck am_santa bf_alice bf_emma bf_isabella bf_lily bm_daniel bm_fable bm_george bm_lewis".split(" ");
const presets = {
  kid_raw_v1: { base: "af_sky", mix: { with: "am_puck", amount: 0.3 }, speed: 1.08, pitch: 2 },
  guide_adult_v1: { base: "am_michael", speed: 1, pitch: 0 },
  narrator_warm_v1: { base: "bm_george", speed: 0.95, pitch: 0 },
  narrator_hype_v1: { base: "af_nova", speed: 1.1, pitch: 0 },
  bot_dry_v1: { base: "am_echo", speed: 1, pitch: 0 },
};
const text = "Hi! This is how I sound. I can tell your story, crack a joke, or keep it calm.";
const cast = {};
const lines = [];
let n = 0;
for (const id of ids) {
  const sp = id.toUpperCase();
  cast[sp] = { base: id, speed: 1, pitch: 0 };
  lines.push({ n: ++n, speaker: sp, text, emotion: "neutral", gap_ms: 900, speed: 1 });
}
for (const [id, v] of Object.entries(presets)) {
  const sp = id.toUpperCase();
  cast[sp] = v;
  lines.push({ n: ++n, speaker: sp, text, emotion: "neutral", gap_ms: 900, speed: 1 });
}
fs.writeFileSync("voice-job.json", JSON.stringify({ lines, cast }));
console.log(lines.length, "samples");
