// Seals a rendered piece before it is passed between machines, and opens it again for the join.
// The key comes from .job.json (written by job.mjs from Nile Motion's sealed job) and is never printed,
// so the pieces kept between steps of a run can't be watched by anyone else.
import crypto from "node:crypto";
import fs from "node:fs";

const [mode, input, output] = process.argv.slice(2);
const { chunk_key: hex } = JSON.parse(fs.readFileSync(".job.json", "utf8"));
if (!/^[a-f0-9]{64}$/.test(hex || "")) throw new Error("This job has no piece key.");
const key = Buffer.from(hex, "hex");
const data = fs.readFileSync(input);
if (mode === "seal") {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([c.update(data), c.final()]);
  fs.writeFileSync(output, Buffer.concat([iv, c.getAuthTag(), body]));
} else if (mode === "open") {
  const d = crypto.createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
  d.setAuthTag(data.subarray(12, 28));
  fs.writeFileSync(output, Buffer.concat([d.update(data.subarray(28)), d.final()]));
} else throw new Error("Usage: node chunk.mjs seal|open <in> <out>");
console.log(mode === "seal" ? "Piece sealed." : "Piece opened.");
