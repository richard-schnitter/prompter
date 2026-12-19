// End-to-end test: iPad prompter + phone sender + simulated Garmin watch requests,
// all against the local mock of Supabase Realtime.
// Usage: node e2e.js [screenshotDir]
const { chromium, devices } = require("playwright");
const { spawn } = require("child_process");
const path = require("path");

const PORT = 8799;
const BASE = "http://localhost:" + PORT;
const SHOTS = process.argv[2];
let failures = 0;
function check(name, ok, extra) {
  console.log((ok ? "PASS " : "FAIL ") + name + (extra !== undefined ? "  (" + extra + ")" : ""));
  if (!ok) failures++;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Exactly what the watch app sends (RemoteLink.post).
async function watchPress(code, cmd, n) {
  const res = await fetch(BASE + "/realtime/v1/api/broadcast", {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: "test-anon-key" },
    body: JSON.stringify({ messages: [{ topic: "tp-" + code, event: "cmd", payload: { c: cmd, n } }] })
  });
  return res.status;
}

(async () => {
  const server = spawn("node", [path.join(__dirname, "mock-supabase.js"), String(PORT)], { stdio: "inherit" });
  await sleep(600);
  const browser = await chromium.launch();
  try {
    // ---------- iPad prompter
    const ipad = await browser.newContext({ ...devices["iPad Pro 11 landscape"], permissions: ["clipboard-read", "clipboard-write"], deviceScaleFactor: 1 });
    const pad = await ipad.newPage();
    pad.on("pageerror", (e) => check("no JS errors on prompter", false, e.message));
    await pad.goto(BASE + "/index.html");
    await pad.waitForFunction(() => document.getElementById("remoteChipText").textContent === "Remote ready", null, { timeout: 5000 });
    check("prompter joins the remote channel", true);
    const code = await pad.evaluate(() => window.__prompter.settings.code);
    check("prompter has a 6-character code", /^[A-Z2-9]{6}$/.test(code), code);

    // ---------- 1. Paste button
    await pad.evaluate(() => navigator.clipboard.writeText("## Intro\r\n\r\n\r\n**Hi everyone**, welcome back.   \r\nToday: soft light."));
    await pad.click("#pasteBtn");
    await pad.waitForFunction(() => document.getElementById("editor").value.length > 0, null, { timeout: 3000 }).catch(() => {});
    const pasted = await pad.inputValue("#editor");
    check("Paste button loads and cleans clipboard text", pasted === "Intro\n\nHi everyone, welcome back.\nToday: soft light.", JSON.stringify(pasted));

    // ---------- 2. Word file
    await pad.setInputFiles("#fileInput", path.join(__dirname, "sample.docx"));
    await pad.waitForFunction(() => document.getElementById("editor").value.includes("Welcome back"));
    const fromDocx = await pad.inputValue("#editor");
    check(".docx file is read in the browser", fromDocx === "Welcome back to the channel.\n[LOOK AT CAMERA 2]\nToday we are lighting a portrait with one light.\nLet us get into it.", JSON.stringify(fromDocx));
    await pad.setInputFiles("#fileInput", path.join(__dirname, "sample.pdf"));
    await pad.waitForFunction(() => document.getElementById("editor").value.includes("forty five"), null, { timeout: 8000 }).catch(() => {});
    const fromPdf = await pad.inputValue("#editor");
    check("PDF: text read, picture and page number skipped, wrapped lines joined",
      fromPdf === "Welcome back to the channel. Today we are lighting a portrait with one soft light, and I will show you exactly where it goes.\n[LOOK AT CAMERA 2]\nThe key light sits about forty five degrees to the side and a little above the eye line of the presenter.", JSON.stringify(fromPdf));
    await pad.setInputFiles("#fileInput", path.join(__dirname, "sample.docx"));
    await pad.waitForFunction(() => document.getElementById("editor").value.startsWith("Welcome back to the channel.\n"));
    const recent = await pad.$$eval("#recentList li", (els) => els.length);
    check("replaced scripts are kept under Recent", recent >= 3, recent + " recent");
    if (SHOTS) await pad.screenshot({ path: SHOTS + "/1-ipad-script-screen.png" });

    // ---------- 3. Phone sends a script via QR link
    const phoneCtx = await browser.newContext({ ...devices["iPhone 14"] });
    const phone = await phoneCtx.newPage();
    phone.on("pageerror", (e) => check("no JS errors on send page", false, e.message));
    await phone.goto(BASE + "/send.html?c=" + code);
    await phone.waitForFunction(() => document.getElementById("status").textContent.includes("Prompter found"), null, { timeout: 5000 });
    check("phone finds the prompter", true);
    const longScript = Array.from({ length: 40 }, (_, i) => "Paragraph " + (i + 1) + ". " + "This is a line the presenter reads out loud to camera. ".repeat(3)).join("\n");
    await phone.fill("#text", longScript);
    await phone.click("#sendBtn");
    await phone.waitForFunction(() => document.getElementById("status").textContent.includes("On the prompter"), null, { timeout: 5000 });
    check("phone gets confirmation from the prompter", true, await phone.textContent("#status"));
    const received = await pad.inputValue("#editor");
    check("script from phone appears on the iPad", received.startsWith("Paragraph 1.") && received.includes("Paragraph 40."));
    if (SHOTS) await phone.screenshot({ path: SHOTS + "/4-phone-send-page.png" });

    // ---------- 4. Watch commands
    check("watch request accepted", (await watchPress(code, "toggle", 1)) === 202);
    await pad.waitForFunction(() => !document.getElementById("prompt").hidden);
    check("START on the watch opens the prompter", true);
    const r0 = await pad.evaluate(() => window.__prompter.offset);
    const H0 = await pad.evaluate(() => document.getElementById("stage").clientHeight);
    check("roll-in: the text starts low on the screen, with no count-in", r0 < -H0 * 0.4, "starts " + Math.round(-r0) + "px below the reading line");
    await sleep(1200);
    const r1 = await pad.evaluate(() => window.__prompter.offset);
    const lead = await pad.evaluate(() => window.__prompter.minOffset());
    check("roll-in: the text glides up", r1 > r0 + (lead - r0) * 0.4, Math.round(r0) + " → " + Math.round(r1) + " (top position " + Math.round(lead) + ")");
    await sleep(2000);
    const o1 = await pad.evaluate(() => window.__prompter.offset);
    await sleep(1000);
    const o2 = await pad.evaluate(() => window.__prompter.offset);
    check("after rolling in, it settles into reading speed", (await pad.evaluate(() => window.__prompter.playing)) && o2 > o1 + 30, Math.round(o1) + " → " + Math.round(o2));

    await watchPress(code, "faster", 2);
    await sleep(300);
    check("the faster command raises the speed", (await pad.evaluate(() => window.__prompter.settings.speed)) === 6);
    await watchPress(code, "faster", 2); // duplicate delivery of the same press
    await sleep(300);
    check("a repeated delivery is ignored", (await pad.evaluate(() => window.__prompter.settings.speed)) === 6);
    await watchPress(code, "slower", 3);
    await sleep(300);
    check("the slower command lowers the speed", (await pad.evaluate(() => window.__prompter.settings.speed)) === 5);
    if (SHOTS) await pad.screenshot({ path: SHOTS + "/2-ipad-prompting.png" });

    const before = await pad.evaluate(() => window.__prompter.offset);
    await watchPress(code, "back", 4);
    await sleep(700);
    const after = await pad.evaluate(() => window.__prompter.offset);
    check("UP rewinds and pauses", after < before && !(await pad.evaluate(() => window.__prompter.playing)), Math.round(before) + " → " + Math.round(after));

    await watchPress(code, "fwd", 5);
    await sleep(700);
    check("DOWN jumps to the next paragraph", (await pad.evaluate(() => window.__prompter.offset)) > after);
    await watchPress(code, "top", 6);
    await sleep(700);
    const topAt = await pad.evaluate(() => [window.__prompter.offset, -3 * window.__prompter.lineH()]);
    check("hold START goes back to the top, 3 blank lines above the script", Math.abs(topAt[0] - topAt[1]) < 1, Math.round(topAt[0]) + " vs " + Math.round(topAt[1]));

    const L = topAt[1] / -3;
    await watchPress(code, "scroll:2.5", 61);   // a swipe up on the watch, measured at 2.5 lines
    await sleep(1500);
    const s1 = await pad.evaluate(() => window.__prompter.offset);
    check("a swipe on while paused moves the text on and starts reading", s1 - topAt[0] > 2.5 * L - 2 && (await pad.evaluate(() => window.__prompter.playing)), ((s1 - topAt[0]) / L).toFixed(2) + " lines");
    await watchPress(code, "scroll:12", 62);
    await sleep(400);
    await watchPress(code, "toggle", 63);   // a tap on the watch while it glides
    await sleep(300);
    const s2 = await pad.evaluate(() => window.__prompter.offset);
    await sleep(600);
    const s3 = await pad.evaluate(() => window.__prompter.offset);
    check("a tap stops a scroll part of the way and pauses", s2 > s1 + 10 && s2 < s1 + 12 * L && Math.abs(s3 - s2) < 1 && !(await pad.evaluate(() => window.__prompter.playing)), ((s2 - s1) / L).toFixed(2) + " of 12 lines");
    await watchPress(code, "scroll:-30", 64);
    await sleep(2500);
    check("a swipe back while paused stops at the 3-line lead and stays paused", Math.abs((await pad.evaluate(() => window.__prompter.offset)) - topAt[1]) < 1 && !(await pad.evaluate(() => window.__prompter.playing)));
    await pad.evaluate(() => document.getElementById("stage").dispatchEvent(new WheelEvent("wheel", { deltaY: 1e6, bubbles: true, cancelable: true })));
    await sleep(1200);
    const end = await pad.evaluate(() => {
      const ps = [...document.querySelectorAll("#script p:not(.blank)")];
      const r = ps[ps.length - 1].getBoundingClientRect();
      const red = document.getElementById("readLine").getBoundingClientRect().top;
      return { past: (red - r.bottom) / window.__prompter.lineH(), onScreen: red > 0 && red < document.getElementById("stage").clientHeight };
    });
    check("at the end the red line runs on 5 lines past the last line, still on screen", end.past > 4.5 && end.past < 5.5 && end.onScreen, end.past.toFixed(2) + " lines");
    await watchPress(code, "top", 65);
    await sleep(700);

    // ---------- 5. Pairing to the watch's own code
    await pad.click("#remoteChip2");
    if (SHOTS) await pad.screenshot({ path: SHOTS + "/3-ipad-remote-dialog.png" });
    await pad.fill("#pairInput", "abc-234");
    check("code box cleans typing", (await pad.inputValue("#pairInput")) === "ABC234");
    await pad.click("#pairForm button");
    await pad.waitForFunction(() => document.getElementById("remoteChipText").textContent === "Watch connected");
    await pad.click("#remoteChip2");
    check("once paired, the Remote screen says Connected and doesn't ask for a code", await pad.evaluate(() =>
      document.getElementById("remoteStatusText").textContent === "Connected" &&
      document.getElementById("watchPair").hidden && !document.getElementById("watchPaired").hidden));
    await pad.evaluate(() => document.getElementById("remoteDialog").close());
    await watchPress("ABC234", "toggle", 7);
    await sleep(400);
    check("after pairing, the watch's code controls the prompter", await pad.evaluate(() => window.__prompter.playing));
    await watchPress(code, "pause", 8); // old code no longer listened to
    await sleep(3400);
    check("the old code is no longer listened to", await pad.evaluate(() => window.__prompter.playing));

    // ---------- 6. Keyboard / Bluetooth clicker
    await pad.keyboard.press("Space");
    await sleep(200);
    check("space bar pauses", !(await pad.evaluate(() => window.__prompter.playing)));

    // ---------- 7. Red line
    await pad.evaluate(() => window.__prompter.command("top"));
    await sleep(600);
    const lineAt = () => pad.evaluate(() => parseFloat(document.getElementById("readLine").style.top));
    await pad.evaluate(() => { window.__prompter.settings.rollIn = false; window.__prompter.settings.speed = 8; window.__prompter.command("play"); });
    await sleep(600);
    const l0 = await lineAt();
    const v0 = await pad.evaluate(() => window.__prompter.view);
    await sleep(900);
    const l1 = await lineAt();
    const v1 = await pad.evaluate(() => window.__prompter.view);
    check("moving mode: text stays still while the red line moves down", Math.abs(v1 - v0) < 1 && l1 > l0 + 40, "line " + Math.round(l0) + " → " + Math.round(l1) + ", page " + Math.round(v0) + " → " + Math.round(v1));
    await pad.evaluate(() => { window.__prompter.settings.speed = 20; });
    await sleep(3500);
    const v2 = await pad.evaluate(() => window.__prompter.view);
    const l2 = await lineAt();
    const H = await pad.evaluate(() => document.getElementById("stage").clientHeight);
    check("moving mode: the page turns and the line stays on screen", v2 > 0 && l2 > 0 && l2 < H * 0.8, "page " + Math.round(v2) + ", line " + Math.round(l2) + " of " + H);
    if (SHOTS) await pad.screenshot({ path: SHOTS + "/5-ipad-red-line.png" });
    await pad.$eval("#guideBtn", (b) => b.click());
    await sleep(500);
    const f1 = await lineAt(); await sleep(600); const f2 = await lineAt();
    const vo = await pad.evaluate(() => Math.abs(window.__prompter.view - window.__prompter.offset) < 1);
    check("fixed mode: red line stays put and the text scrolls", vo && Math.abs(f2 - f1) < 1, Math.round(f1) + " / " + Math.round(f2));
    await pad.$eval("#guideBtn", (b) => b.click());
    await pad.evaluate(() => window.__prompter.command("pause"));
    await pad.evaluate(() => window.__prompter.command("fwd"));
    await sleep(1200);
    const onLetters = await pad.evaluate(() => {
      const red = document.getElementById("readLine").getBoundingClientRect().top;
      const fs = window.__prompter.settings.fontSize;
      const p = [...document.querySelectorAll("#script p:not(.blank)")].find((el) => { const d = red - el.getBoundingClientRect().top; return d >= 0 && d < fs * 1.38; });
      return p ? (red - p.getBoundingClientRect().top) / fs : -1;
    });
    check("a paragraph jump puts the red line on the tops of the letters of its first line", onLetters > 0.15 && onLetters < 0.5, onLetters.toFixed(2) + " of the text size below the line's top");

    // ---------- 7b. The phone's Back button
    await pad.evaluate(() => history.back());
    await sleep(600);
    check("Back while reading goes to the opening screen, not out of the app", await pad.evaluate(() => !document.getElementById("home").hidden && location.pathname.endsWith("/index.html")));
    await pad.click("#startBtn");
    await sleep(600);

    // ---------- 8. Hiding the controls
    await pad.evaluate(() => window.__prompter.command("pause"));
    await pad.click("#hideBtn");
    await sleep(400);
    const hidden = await pad.evaluate(() => document.getElementById("toolbar").classList.contains("away") && !document.getElementById("showHandle").hidden);
    check("Hide button hides the controls and leaves a handle", hidden);
    await pad.mouse.click(600, 300); await sleep(200);
    const stillHidden = await pad.evaluate(() => document.getElementById("toolbar").classList.contains("away") && window.__prompter.playing);
    check("controls stay hidden while tapping the text to play", stillHidden);
    await pad.evaluate(() => window.__prompter.command("pause"));
    if (SHOTS) await pad.screenshot({ path: SHOTS + "/6-ipad-controls-hidden.png" });
    await pad.click("#showHandle"); await sleep(400);
    check("the handle brings the controls back", await pad.evaluate(() => !document.getElementById("toolbar").classList.contains("away") && document.getElementById("showHandle").hidden));
    const box = await pad.locator("#toolbar").boundingBox();
    await pad.mouse.move(box.x + 30, box.y + 20); await pad.mouse.down(); await pad.mouse.move(box.x + 30, box.y + 90, { steps: 5 }); await pad.mouse.up();
    await sleep(400);
    check("swiping down on the controls hides them", await pad.evaluate(() => document.getElementById("toolbar").classList.contains("away")));
    await pad.keyboard.press("h"); await sleep(300);
    check("H key toggles them back", await pad.evaluate(() => !document.getElementById("toolbar").classList.contains("away")));

    // ---------- 9. Mirror
    await pad.click("#mirrorBtn");
    check("mirror flips the text", await pad.evaluate(() => getComputedStyle(document.getElementById("mirror")).transform.startsWith("matrix(-1")));
    await pad.click("#mirrorBtn");
  } finally {
    await browser.close();
    server.kill();
  }
  console.log(failures ? failures + " FAILED" : "ALL PASSED");
  process.exit(failures ? 1 : 0);
})();
