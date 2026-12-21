// Uploads the cut-outs with the short-lived key Nile Motion made for this job only (never printed).
import { put } from "@vercel/blob/client";
import fs from "node:fs";

const saved = JSON.parse(fs.readFileSync(".job.json", "utf8"));
if (!saved.job || !saved.upload_token) throw new Error("Run job.mjs --layers first.");
await put(`layers/${saved.job}/layers.json`, fs.readFileSync("layers.json"), { access: "public", token: saved.upload_token, contentType: "application/json", multipart: true });
console.log("Uploaded the cut-outs", Math.round(fs.statSync("layers.json").size / 1024), "KB");
