// Uploads the finished MP4 with the short-lived key Nile Motion made for this render only.
// The key comes from .job.json (written by job.mjs) or UPLOAD_TOKEN, and is never printed.
import { put } from "@vercel/blob/client";
import fs from "node:fs";

const [file, pathnameArg] = process.argv.slice(2);
const saved = fs.existsSync(".job.json") ? JSON.parse(fs.readFileSync(".job.json", "utf8")) : {};
const token = saved.upload_token || process.env.UPLOAD_TOKEN;
const pathname = pathnameArg || (saved.job ? `renders/${saved.job}/video.mp4` : "");
if (!file || !pathname || !token) throw new Error("Usage: node upload.mjs <file.mp4> [pathname] (needs .job.json or UPLOAD_TOKEN)");
await put(pathname, fs.readFileSync(file), { access: "public", token, contentType: "video/mp4", multipart: true, addRandomSuffix: true });
console.log("Uploaded", Math.round(fs.statSync(file).size / 1024), "KB");
