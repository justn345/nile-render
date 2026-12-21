// Unlocks a render job inside GitHub Actions without printing anything private.
// The job's inputs are read from the event file (never from env, which the log shows), every private
// value is masked first, and the sealed details are opened by Nile Motion only after GitHub's
// signed OIDC token proves this is our own render workflow.
import fs from "node:fs";

const mask = (v) => {
  if (v) for (const part of String(v).split(/\s+/)) if (part) process.stdout.write(`::add-mask::${part}\n`);
};
const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};

const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
const inputs = event.inputs || {};
mask(inputs.app);
mask(inputs.payload);
const job = String(inputs.job || "");
if (!/^[a-z0-9]+-[a-f0-9]{12}$/.test(job)) fail("Bad job id");
let app;
try {
  app = new URL(String(inputs.app || ""));
} catch {
  fail("Bad app address");
}
if (app.protocol !== "https:" && app.hostname !== "localhost") fail("The app address must be https");
mask(app.host);

const reqUrl = process.env.ACTIONS_ID_TOKEN_REQUEST_URL;
const reqToken = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
if (!reqUrl || !reqToken) fail("This workflow needs the id-token: write permission.");
const oidc = await fetch(`${reqUrl}&audience=nile-motion-render`, { headers: { authorization: `Bearer ${reqToken}` } }).then((r) => r.json());
mask(oidc.value);

const res = await fetch(new URL("/api/render/open", app), {
  method: "POST",
  headers: { authorization: `Bearer ${oidc.value}`, "content-type": "application/json" },
  body: JSON.stringify({ job, payload: inputs.payload }),
});
if (!res.ok) fail(`Nile Motion refused to open the job (${res.status}).`);
const { html_url, upload_token, chunk_key, timing_token, kind } = await res.json();
mask(html_url);
mask(upload_token);
mask(chunk_key);
mask(timing_token);
const voice = process.argv.includes("--voice");
const edit = process.argv.includes("--edit");
const study = process.argv.includes("--study");
const layers = process.argv.includes("--layers");
const want = voice ? "voice" : edit ? "edit" : study ? "study" : layers ? "layers" : "render";
if ((kind || "render") !== want) fail("This job is for another workflow.");

const src = new URL(html_url);
if (src.protocol !== "https:" || !src.hostname.endsWith(".public.blob.vercel-storage.com")) fail("Refusing an unexpected video address");
const html = await fetch(src).then((r) => {
  if (!r.ok) fail(`Could not fetch the video file (${r.status}).`);
  return r.text();
});
if (html.length > 60_000_000) fail("The file is too big.");
fs.writeFileSync(voice ? "voice-job.json" : edit ? "edit-job.json" : study ? "study-job.json" : layers ? "layers-job.json" : "video.html", html);
fs.writeFileSync(".job.json", JSON.stringify({ job, upload_token, timing_token: voice ? timing_token : "", chunk_key: /^[a-f0-9]{64}$/.test(chunk_key || "") ? chunk_key : "" }), { mode: 0o600 });
console.log("Job unlocked.");
