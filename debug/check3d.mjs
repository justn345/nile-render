import { chromium } from "playwright";
import fs from "node:fs";
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
fs.mkdirSync("out", { recursive: true });
for (const name of ["t3d", "story3d", "couple", "turn"]) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on("pageerror", (e) => console.log(name, "pageerror:", String(e).slice(0, 400)));
  page.on("console", (m) => m.type() === "error" && console.log(name, "console error:", m.text().slice(0, 300)));
  page.on("requestfailed", (r) => console.log(name, "requestfailed:", r.url().slice(-80), r.failure()?.errorText));
  await page.goto("file://" + process.cwd() + `/debug/${name}.html`);
  await page.waitForTimeout(5000);
  console.log(name, "state:", JSON.stringify(await page.evaluate(() => ({ tl: !!(window.__timelines && window.__timelines.main), pending: window.__nile3dPending, canvas: document.querySelectorAll("canvas").length }))));
  for (const t of [1.5, 5]) {
    await page.evaluate((t) => window.__timelines && window.__timelines.main && window.__timelines.main.seek(t), t);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `out/${name}-${t}.png` });
  }
  await page.close();
}
await browser.close();
