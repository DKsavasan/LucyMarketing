// The whole story as pictures: node tools/film.mjs <base url with query and hash> <folder> [seconds between] [longest seconds] [--hand]
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
const { chromium } = createRequire(new URL("../../../packages/ui/package.json", import.meta.url))("playwright");
const [url, dir, every = "2", longest = "260"] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const cache = `${homedir()}/Library/Caches/ms-playwright`, shells = readdirSync(cache).filter((d) => d.startsWith("chromium_headless_shell-")).sort().reverse();
const browser = await chromium.launch(shells[0] ? { executablePath: `${cache}/${shells[0]}/chrome-headless-shell-mac-arm64/chrome-headless-shell` } : { channel: "chrome" }); const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const log = []; const say = (s) => { log.push(s); console.log(s); };
page.on("pageerror", (e) => say(`PAGE ERROR ${e.message.slice(0, 300)}`)); page.on("console", (m) => { if (m.type() === "error") say(`CONSOLE ${m.text().slice(0, 200)}`); });
page.on("requestfailed", (r) => say(`REQUEST FAILED ${r.url()}`)); page.on("request", (r) => { if (!r.url().startsWith(new URL(url).origin) && !r.url().startsWith("data:") && !r.url().startsWith("blob:")) say(`OUTSIDE REQUEST ${r.url()}`); });
page.on("response", (r) => { if (r.status() >= 400) say(`HTTP ${r.status()} ${r.url()}`); });
await page.goto(url, { waitUntil: "load" });
const t0 = Date.now(); let scene = "", n = 0, since = 0;
while (Date.now() - t0 < Number(longest) * 1000) {
  await page.waitForTimeout(Math.max(0, n * Number(every) * 1000 - (Date.now() - t0)));
  const now = new URL(page.url()).hash.slice(1), s = Math.round((Date.now() - t0) / 100) / 10;
  if (now !== scene) { say(`${s}s  ${scene || "start"} took ${Math.round((s - since) * 10) / 10}s, now ${now}`); scene = now; since = s; }
  const f = `${dir}/${String(n).padStart(3, "0")}-${scene.split("/")[0]}.jpg`; await page.screenshot({ path: f, type: "jpeg", quality: 80 }).catch((e) => say(`SHOT ${e.message.slice(0, 80)}`)); n++;
  if (scene === "learn" && s - since > 24) break;
}
writeFileSync(`${dir}/log.txt`, log.join("\n")); await browser.close();
