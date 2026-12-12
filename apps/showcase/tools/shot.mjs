// Pictures of a scene at given moments: node tools/shot.mjs plan 500,3000,9000 /path/prefix [--auto] [--mobile] [--click "Button text@2000"]...
import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
const { chromium } = createRequire(new URL("../../../packages/ui/package.json", import.meta.url))("playwright");
const [scene, times, prefix, ...rest] = process.argv.slice(2);
const clicks = rest.flatMap((a, i) => (a === "--click" ? [rest[i + 1]] : [])).map((c) => { const at = c.lastIndexOf("@"); return { text: c.slice(0, at), ms: Number(c.slice(at + 1)) }; });
// Whichever headless browser is already on this Mac, newest first
const cache = `${homedir()}/Library/Caches/ms-playwright`, shells = readdirSync(cache).filter((d) => d.startsWith("chromium_headless_shell-")).sort().reverse();
const browser = await chromium.launch(shells[0] ? { executablePath: `${cache}/${shells[0]}/chrome-headless-shell-mac-arm64/chrome-headless-shell` } : { channel: "chrome" }); const page = await browser.newPage({ viewport: rest.includes("--mobile") ? { width: 390, height: 844 } : { width: 1440, height: 900 } });
page.on("pageerror", (e) => console.log("PAGE ERROR", e.message.slice(0, 400))); page.on("console", (m) => { if (m.type() === "error") console.log("CONSOLE", m.text().slice(0, 300)); });
await page.goto(`http://127.0.0.1:3400/${rest.includes("--auto") ? "?auto=1" : ""}#${scene}`, { waitUntil: "load" });
const t0 = Date.now(), events = [...times.split(",").map((t) => ({ ms: Number(t) })), ...clicks].sort((a, b) => a.ms - b.ms);
for (const e of events) {
  await page.waitForTimeout(Math.max(0, e.ms - (Date.now() - t0)));
  if (e.text) await page.getByText(e.text, { exact: false }).first().click({ timeout: 3000 }).catch((x) => console.log("CLICK FAILED", e.text, x.message.split("\n")[0]));
  else { const f = `${prefix}-${scene}-${e.ms}.png`; await page.screenshot({ path: f }); console.log(f); }
}
await browser.close();
