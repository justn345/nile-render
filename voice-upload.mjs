// Uploads the finished voice track and its word timings with the short-lived keys Nile Motion made
// for this voice job only. The keys come from .job.json (written by job.mjs --voice) and are never printed.
import { put } from "@vercel/blob/client";
import fs from "node:fs";

const saved = JSON.parse(fs.readFileSync(".job.json", "utf8"));
if (!saved.job || !saved.upload_token || !saved.timing_token) throw new Error("Run job.mjs --voice first.");
await put(`voices/${saved.job}/voice.webm`, fs.readFileSync("voice.webm"), { access: "public", token: saved.upload_token, contentType: "audio/webm", multipart: true, addRandomSuffix: true });
await put(`voices/${saved.job}/timing.json`, fs.readFileSync("timing.json"), { access: "public", token: saved.timing_token, contentType: "application/json", addRandomSuffix: true });
console.log("Uploaded the voice", Math.round(fs.statSync("voice.webm").size / 1024), "KB");
