// The story as a presenter does it: real clicks, then the keys. node tools/hand.mjs <base url> <folder>
import { mkdirSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
const { chromium } = createRequire(new URL("../../../packages/ui/package.json", import.meta.url))("playwright");
const [base, dir] = process.argv.slice(2); mkdirSync(dir, { recursive: true });
const cache = `${homedir()}/Library/Caches/ms-playwright`, shells = readdirSync(cache).filter((d) => d.startsWith("chromium_headless_shell-")).sort().reverse();
const browser = await chromium.launch({ executablePath: `${cache}/${shells[0]}/chrome-headless-shell-mac-arm64/chrome-headless-shell` }); const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on("pageerror", (e) => console.log("PAGE ERROR", e.message.slice(0, 300))); page.on("console", (m) => { if (m.type() === "error") console.log("CONSOLE", m.text().slice(0, 200)); });
const scene = () => new URL(page.url()).hash.slice(1), wait = (ms) => page.waitForTimeout(ms); let n = 0;
const shot = async (name) => page.screenshot({ path: `${dir}/${String(n++).padStart(2, "0")}-${name}.jpg`, type: "jpeg", quality: 85 });
const click = async (text, want) => { try { await page.getByRole("button", { name: text }).last().click({ timeout: 9000 }); } catch (e) { console.log("FAILED", scene(), String(text), e.message.split("\n")[0]); await shot("failed"); return; } await wait(250); const ok = !want || scene().split("/")[0] === want; console.log(ok ? "ok  " : "WRONG", String(text), "->", scene()); };
await page.goto(`${base}#signup`, { waitUntil: "load" });
// Fast hands: every main button is pressed early
await wait(700); await click(/Create account/, "website"); await wait(500); await click(/Read my website/, "website"); await wait(1500); await click(/Looks right/, "website"); await wait(600); await shot("website-early"); await click(/Looks right/, "market");
await wait(600); await shot("market-early"); await click(/Connect your ad accounts/, "connect"); await wait(500); await click(/Connect all five/, "connect"); await click(/Make your first campaign/, "brief");
await wait(600); await click(/Make a plan/, "plan"); await wait(500); await page.mouse.click(800, 500); await wait(700); await shot("plan-skipped"); await wait(6500); await shot("plan-full"); await click(/Make the ads/, "making");
await wait(900); await click(/Skip to the ads/, "ads"); await wait(900); await click(/Open “Keys today/, "ads"); await wait(800); await page.getByRole("textbox", { name: "Ask for a change" }).click(); await wait(1700); await click(/Change it/, "ads"); await wait(3600); await shot("ad-changed"); await click(/Back to all ads/, "ads"); await wait(500); await click(/^TikTok$/, "ads").catch(() => {}); await wait(500); await shot("ads-filter");
await click(/Approve and publish/, "publish"); await wait(500); await click(/Publish to 5/, "publish"); await wait(9300); await shot("launch-rejected"); await click(/Fix and send again/, "publish"); await wait(1000); await shot("launch-fixing"); await click(/See results/, "results");
await wait(500); await click(/Play 14 days/, "results"); await wait(2500); await click(/Skip to day 14/, "results"); await wait(2600); await shot("results-skipped"); await click(/Move it/, "results"); await wait(1400); await shot("results-moved"); await click(/What Lucy learned/, "learn"); await wait(8500); await shot("learn"); await click(/Done for today/, "learn"); await wait(4200); await shot("closing");
// Keys
await page.keyboard.press("Escape"); await wait(400); await shot("escape"); await page.keyboard.press("ArrowRight"); await wait(3500); await shot("arrow-closing"); await click(/Play the demo again/, "signup"); await wait(400); await shot("restart");
for (const [key, want] of [["ArrowRight", "website"], ["ArrowRight", "market"], ["ArrowLeft", "website"], ["ArrowRight", "market"]]) { await page.keyboard.press(key); await wait(350); console.log(scene() === want ? "ok  " : "WRONG", key, "->", scene()); }
await wait(1800); await page.keyboard.press("Space"); await wait(200); const a = await page.locator("main").innerText(); await wait(3000); const b = await page.locator("main").innerText(); console.log(a === b ? "ok   pause holds" : "WRONG pause moves"); await page.keyboard.press("Space"); await wait(3000); console.log((await page.locator("main").innerText()) !== b ? "ok   goes on after pause" : "WRONG stays still");
await page.keyboard.press("r"); await wait(500); console.log((await page.locator("main").innerText()).length < b.length ? "ok   R starts the scene again" : "WRONG R"); await page.keyboard.press("."); await wait(300); await shot("presenter-bar"); await page.keyboard.press("p"); await wait(14500); console.log(scene() === "connect" ? "ok   P turns hands-free on" : `check P: ${scene()}`); await browser.close();
