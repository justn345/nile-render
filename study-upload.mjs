// Uploads the study (pictures and timed words) with the short-lived key Nile Motion made for this job only.
// The key comes from .job.json (written by job.mjs --study) and is never printed.
import { put } from "@vercel/blob/client";
import fs from "node:fs";

const saved = JSON.parse(fs.readFileSync(".job.json", "utf8"));
if (!saved.job || !saved.upload_token) throw new Error("Run job.mjs --study first.");
await put(`studies/${saved.job}/study.json`, fs.readFileSync("study.json"), { access: "public", token: saved.upload_token, contentType: "application/json", multipart: true, addRandomSuffix: true });
console.log("Uploaded the study", Math.round(fs.statSync("study.json").size / 1024), "KB");
