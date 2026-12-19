(function () {
  const $ = (id) => document.getElementById(id);
  const { Relay, makeCode, normaliseCode, isConfigured } = window.PrompterRelay;
  const { clean, fileToText, titleOf } = window.ScriptFile;

  // ---------------------------------------------------------------- settings
  const DEFAULTS = {
    fontSize: 64, column: 80, mirror: false, speed: 5,
    readLine: 0.3, guide: "moving", rollIn: true, toolbarHidden: false, pauseOnRewind: true, code: "", paired: false
  };
  // First run: pick a text size that suits the screen (about 9 words a line on an iPad, fewer on a phone).
  DEFAULTS.fontSize = Math.round(Math.max(30, Math.min(72, Math.min(innerWidth, innerHeight * 1.6) / 16)));
  const settings = Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem("tp.settings") || "{}"));
  const saveSettings = () => localStorage.setItem("tp.settings", JSON.stringify(settings));
  if (!settings.code) { settings.code = makeCode(); saveSettings(); }

  // ---------------------------------------------------------------- toast / flash
  let toastTimer;
  function toast(msg, ms = 2600) {
    const t = $("toast");
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, ms);
  }
  let flashTimer;
  function flash(msg) {
    const f = $("flash");
    f.textContent = msg; f.classList.add("show");
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => f.classList.remove("show"), 1100);
  }

  // ---------------------------------------------------------------- script storage
  const editor = $("editor");
  editor.value = localStorage.getItem("tp.current") || "";

  function getRecent() { try { return JSON.parse(localStorage.getItem("tp.recent") || "[]"); } catch { return []; } }
  function remember(text) {
    text = text.trim();
    if (!text) return;
    const recent = getRecent().filter((r) => r.text !== text);
    recent.unshift({ title: titleOf(text), text, at: Date.now() });
    localStorage.setItem("tp.recent", JSON.stringify(recent.slice(0, 20)));
    renderRecent();
  }
  function renderRecent() {
    const list = $("recentList");
    const recent = getRecent();
    $("recentWrap").hidden = recent.length === 0;
    list.innerHTML = "";
    recent.forEach((r, i) => {
      const li = document.createElement("li");
      const open = document.createElement("button");
      open.className = "open"; open.type = "button";
      open.textContent = r.title;
      const when = document.createElement("span");
      when.className = "when";
      const words = r.text.split(/\s+/).filter(Boolean).length;
      when.textContent = new Date(r.at).toLocaleString() + " · " + words + " words";
      open.appendChild(when);
      open.onclick = () => { setScript(r.text, { keepHistory: false }); toast("Loaded “" + r.title + "”"); };
      const del = document.createElement("button");
      del.className = "del"; del.type = "button"; del.textContent = "✕"; del.title = "Remove";
      del.onclick = () => {
        const all = getRecent(); all.splice(i, 1);
        localStorage.setItem("tp.recent", JSON.stringify(all)); renderRecent();
      };
      li.append(open, del);
      list.appendChild(li);
    });
  }

  function updateStats() {
    const words = editor.value.split(/\s+/).filter(Boolean).length;
    const mins = words / 150;
    const time = mins < 1 ? Math.max(1, Math.round(mins * 60)) + " s" : mins.toFixed(1).replace(/\.0$/, "") + " min";
    $("stats").textContent = words + " words · about " + time + " to read";
    $("startBtn").disabled = words === 0;
  }

  let saveTimer;
  editor.addEventListener("input", () => {
    updateStats();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => localStorage.setItem("tp.current", editor.value), 400);
  });

  // Replace the current script. The old one goes to Recent, so nothing is ever lost.
  function setScript(text, { keepHistory = true } = {}) {
    const cleaned = clean(text);
    if (!cleaned) { toast("That was empty — nothing to load."); return false; }
    if (keepHistory && editor.value.trim() && editor.value.trim() !== cleaned) remember(editor.value);
    editor.value = cleaned;
    localStorage.setItem("tp.current", cleaned);
    remember(cleaned);
    updateStats();
    if (!$("prompt").hidden) { buildScript(); jumpTo(minOffset(), false); pause(); }
    return true;
  }

  // ---------------------------------------------------------------- getting text in
  $("pasteBtn").onclick = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (setScript(text)) toast("Script pasted ✓");
    } catch {
      editor.focus(); editor.select();
      toast("Press and hold in the box, then tap Paste.", 4000);
    }
  };

  // Ctrl/Cmd+V anywhere outside the text box replaces the script.
  document.addEventListener("paste", (e) => {
    if (e.target === editor || e.target.tagName === "INPUT") return;
    const text = e.clipboardData && e.clipboardData.getData("text/plain");
    if (text) { e.preventDefault(); if (setScript(text)) toast("Script pasted ✓"); }
  });

  async function loadFile(file) {
    try {
      const text = await fileToText(file);
      if (setScript(text)) toast("Loaded " + file.name + " ✓");
    } catch (err) {
      toast(err.message || "Couldn't read that file.", 5000);
    }
  }
  $("openBtn").onclick = () => $("fileInput").click();
  $("fileInput").onchange = (e) => { if (e.target.files[0]) loadFile(e.target.files[0]); e.target.value = ""; };

  let dragDepth = 0;
  document.addEventListener("dragenter", (e) => { e.preventDefault(); dragDepth++; $("dropOverlay").hidden = false; });
  document.addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; $("dropOverlay").hidden = true; } });
  document.addEventListener("dragover", (e) => e.preventDefault());
  document.addEventListener("drop", (e) => {
    e.preventDefault(); dragDepth = 0; $("dropOverlay").hidden = true;
    const file = e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) return loadFile(file);
    const text = e.dataTransfer.getData("text/plain");
    if (text && setScript(text)) toast("Script dropped in ✓");
  });

  $("clearBtn").onclick = () => {
    if (editor.value.trim()) remember(editor.value);
    editor.value = ""; localStorage.setItem("tp.current", ""); updateStats();
    toast("Cleared. The old script is under Recent.");
  };

  // ---------------------------------------------------------------- prompting
  const stage = $("stage"), scroller = $("scroller"), scriptEl = $("script"), mirrorEl = $("mirror");
  let paras = [];          // <p> elements that can be jumped to
  let offset = 0;          // reading position in px (what speed, rewind and next act on)
  let view = 0;            // how far the page is scrolled; equals offset when the red line is fixed
  let viewAnim = null;     // page-turn animation for the moving red line
  let velocity = 0;        // current px/s (eased)
  let playing = false;
  let anim = null;         // {from, to, start, dur}
  let lastFrame = 0;
  let rolling = false;     // text rolling in from the bottom of the screen at the start
  let rollSpan = 0;        // how far the roll-in travels before reaching the top position
  let wakeLock = null;
  let glideLeft = 0;       // px still to travel while a swipe on the watch moves the text, else 0
  let glideWasPlaying = false;   // read on once the glide ends
  let glideFromPlaying = false;  // it was playing when the glide began

  const LEAD_LINES = 3;    // blank lines the reading line may sit above the first line
  const END_LINES = 5;     // lines the reading line runs on past the last line of text before it stops
  function lineH() { return settings.fontSize * 1.38; }
  // How far below the top of a line of text the tops of its capital letters sit. The red line is drawn
  // there, touching the letters: a line is read while the red line is on it. Measured from the real font.
  let letterTopPx = 0;
  function measureLetterTop() {
    let v = settings.fontSize * 0.3;
    try {
      const cs = getComputedStyle(scriptEl);
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.font = cs.fontWeight + " " + settings.fontSize + "px " + cs.fontFamily;
      const m = ctx.measureText("HETN");
      if (m.fontBoundingBoxAscent > 0 && m.actualBoundingBoxAscent > 0) {
        v = (lineH() - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2 + m.fontBoundingBoxAscent - m.actualBoundingBoxAscent + 1;
      }
    } catch { /* keep the estimate */ }
    letterTopPx = v;
  }
  function readLineY() { return stage.clientHeight * settings.readLine; }
  // Top: the reading line sits LEAD_LINES blank lines above the first line of the script.
  function minOffset() { return -LEAD_LINES * lineH(); }
  // End: the red line runs on END_LINES lines past the bottom of the last line of text, and the page
  // keeps scrolling with it (the red line keeps its usual place on screen), then it stops.
  function maxOffset() {
    if (!paras.length) return 0;
    const last = paras[paras.length - 1];
    return Math.max(0, last.offsetTop + last.offsetHeight + END_LINES * lineH() - letterTopPx - readLineY());
  }
  function clampOffset(o) { return Math.max(minOffset(), Math.min(maxOffset(), o)); }
  function targetSpeed() { return settings.speed * settings.fontSize * 0.22; }

  function buildScript() {
    scriptEl.innerHTML = "";
    const lines = clean(editor.value).split("\n");
    paras = [];
    for (const line of lines) {
      const p = document.createElement("p");
      if (!line.trim()) { p.className = "blank"; scriptEl.appendChild(p); continue; }
      if (/^\[.*\]$/.test(line.trim())) p.className = "cue";
      p.textContent = line;
      scriptEl.appendChild(p);
      paras.push(p);
    }
    const end = document.createElement("div");
    end.className = "end"; end.textContent = "— end —";
    scriptEl.appendChild(end);
    applyLayout();
  }

  function applyLayout() {
    scriptEl.style.setProperty("--fs", settings.fontSize + "px");
    measureLetterTop();
    scriptEl.style.setProperty("--col", settings.column + "%");
    scriptEl.style.paddingTop = readLineY() + "px";
    scriptEl.style.paddingBottom = stage.clientHeight + "px";
    $("guideBtn").textContent = settings.guide === "moving" ? "Line: moving" : "Line: fixed";
    mirrorEl.classList.toggle("flipped", settings.mirror);
    stage.classList.toggle("mirrored", settings.mirror); // on-screen messages flip too, so they read right on the glass
    $("mirrorBtn").classList.toggle("on", settings.mirror);
    $("speedOut").textContent = settings.speed;
    offset = Math.min(offset, maxOffset());
    render();
  }

  function paraTarget(i) { return Math.min(maxOffset(), Math.max(0, paras[i].offsetTop - readLineY())); }
  function currentPara() {
    let idx = 0;
    for (let i = 0; i < paras.length; i++) { if (paraTarget(i) <= offset + 2) idx = i; else break; }
    return idx;
  }

  function render() {
    const v = view;
    scroller.style.transform = "translate3d(0," + (-v) + "px,0)";
    // The red line runs along the tops of the letters of the line being read.
    $("readLine").style.top = (offset + readLineY() - v + letterTopPx) + "px";
    const max = maxOffset();
    $("progressFill").style.width = (max ? Math.max(0, offset / max) * 100 : 0) + "%";
  }

  function frame(t) {
    const dt = lastFrame ? Math.min(0.05, (t - lastFrame) / 1000) : 0;
    lastFrame = t;
    const top = minOffset();
    if (anim) {
      const k = Math.min(1, (t - anim.start) / anim.dur);
      const e = 1 - Math.pow(1 - k, 3);
      offset = anim.from + (anim.to - anim.from) * e;
      if (k >= 1) anim = null;
    } else if (glideLeft) {
      // A swipe on the watch: the text moves that far and eases to a stop, like a trackpad.
      let step = glideLeft * (1 - Math.exp(-GLIDE_EASE * dt));
      if (Math.abs(glideLeft - step) < 0.5) step = glideLeft;
      const next = clampOffset(offset + step);
      const blocked = Math.abs(next - offset) < Math.abs(step) - 0.01;   // reached the top or the end
      view += next - offset;   // like dragging: the text moves under the red line
      offset = next;
      viewAnim = null;
      glideLeft -= step;
      // Nearly there: hand over to reading (if it was playing) instead of waiting for the last creep.
      if (blocked || Math.abs(glideLeft) < lineH() * 0.25) endGlide();
    } else {
      let goal = playing ? targetSpeed() : 0;
      if (playing && rolling && offset < top) {
        // Roll-in: the text glides up from the bottom fast, then settles into reading speed
        // as the reading line reaches the top position (a few blank lines above the first line).
        goal += (rollSpan / 1.6 - goal) * Math.min(1, (top - offset) / (rollSpan * 0.5));
      }
      velocity += (goal - velocity) * Math.min(1, dt * 4);   // ease in/out over ~0.5 s
      if (Math.abs(velocity) < 0.5 && !playing) velocity = 0;
      offset += velocity * dt;
      if (offset >= maxOffset()) { offset = maxOffset(); if (playing) { pause(); flash("End of script"); } }
    }
    if (offset >= top) rolling = false;
    if (offset < top && !rolling) offset = top;
    followView(t);
    render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // Moving red line: the text stays still and the line travels down it. When the line gets
  // low on the screen the page turns (glides up) so the line is near the top again.
  function followView(t) {
    if (settings.guide !== "moving" || rolling) { view = offset; viewAnim = null; return; }
    const H = stage.clientHeight;
    const lineY = offset + readLineY() - view;
    if (!viewAnim && (lineY > H * 0.68 || lineY < H * 0.05)) {
      viewAnim = { from: view, to: Math.max(minOffset(), offset + readLineY() - H * 0.12), start: t, dur: 650 };
    }
    if (viewAnim) {
      const k = Math.min(1, (t - viewAnim.start) / viewAnim.dur);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      view = viewAnim.from + (viewAnim.to - viewAnim.from) * e;
      if (k >= 1) viewAnim = null;
    }
  }

  // Manual scrolling moves the text under the line, so the line keeps its place on screen.
  function scrollBy(newOffset) {
    newOffset = clampOffset(newOffset);
    view += newOffset - offset;
    offset = newOffset;
    viewAnim = null;
    render();
  }

  function jumpTo(target, animate = true) {
    target = clampOffset(target);
    velocity = 0;
    rolling = false;
    glideLeft = 0; glideWasPlaying = false;
    if (animate) anim = { from: offset, to: target, start: performance.now(), dur: 350 };
    else { anim = null; offset = target; view = target; viewAnim = null; }
  }

  let playStartedAt = -1e9;
  function setPlayingUI() {
    $("playBtn").textContent = playing ? "❚❚" : "▶";
    if (playing) playStartedAt = performance.now();
    showToolbar();
  }

  // Distance the text travels while rolling in: it starts with the first line near the bottom.
  function rollDistance() { return Math.max(0, stage.clientHeight * (1 - settings.readLine) - settings.fontSize * 1.6); }

  function play() {
    if (playing) return;
    const top = minOffset();
    if (settings.rollIn && !rolling && !anim && !glideLeft && offset >= top && offset < top + 4) {
      rolling = true;
      const start = Math.min(top - lineH(), -rollDistance());
      rollSpan = top - start;
      offset = start;
      view = offset; viewAnim = null; velocity = 0;
    }
    playing = true; setPlayingUI();
  }
  function pause() {
    playing = false; setPlayingUI();
  }
  function toggle() { playing ? pause() : play(); }

  function changeSpeed(d) {
    settings.speed = Math.max(1, Math.min(20, settings.speed + d));
    saveSettings();
    $("speedOut").textContent = settings.speed;
  }
  function back() {
    if (!paras.length) return;
    let i = currentPara();
    if (settings.pauseOnRewind) pause();
    if (offset - paraTarget(i) < lineH() * 1.2) {
      // Already at the start of this paragraph: go one further back, or up into the blank lead-in.
      if (i === 0) { jumpTo(minOffset()); return; }
      i--;
    }
    jumpTo(paraTarget(i));
  }
  function forward() {
    if (!paras.length) return;
    // From the blank lead-in above the script, "next" goes to the first paragraph.
    const i = offset < paraTarget(0) - 2 ? 0 : Math.min(paras.length - 1, currentPara() + 1);
    jumpTo(paraTarget(i));
  }
  function toTop() { pause(); jumpTo(minOffset()); }

  // Swiping up or down on the watch ("scroll:<lines>", negative = back): the watch measures how far
  // and how fast the finger moved, and the text moves that many lines, easing to a stop like a
  // trackpad. Swipes the same way add up; one the other way takes over, and a tap on the watch
  // (play/pause) stops it.
  // Once the glide ends it reads on from the new place, unless it was paused and the swipe went back
  // up towards the start: then it waits for play.
  const GLIDE_EASE = 2.5;   // per second: about 90% of the way after one second
  function glide(lines) {
    if (!lines) return;
    if (!glideLeft) glideFromPlaying = playing || rolling;
    glideWasPlaying = glideFromPlaying || lines > 0;
    anim = null; velocity = 0; rolling = false;
    if (playing) { playing = false; setPlayingUI(); }
    const px = lines * lineH();
    glideLeft = Math.sign(glideLeft) === Math.sign(px) ? glideLeft + px : px;
  }
  function endGlide() {
    if (!glideLeft) return;
    glideLeft = 0;
    if (glideWasPlaying) { playing = true; setPlayingUI(); }
    glideWasPlaying = false;
  }
  // A tap on the watch: everything stops where it is.
  function stopAll() {
    glideLeft = 0; glideWasPlaying = false; velocity = 0;
    pause();
  }

  // One place that every input (watch, keyboard, buttons) goes through.
  const COMMANDS = {
    toggle: () => { toggle(); flash(playing ? "▶ Play" : "❚❚ Pause"); },
    play: () => { play(); flash("▶ Play"); },
    pause: () => { pause(); flash("❚❚ Pause"); },
    faster: () => { changeSpeed(1); flash("Speed " + settings.speed); },
    slower: () => { changeSpeed(-1); flash("Speed " + settings.speed); },
    back: () => { back(); flash("⟲ Back a paragraph"); },
    fwd: () => { forward(); flash("⟳ Next paragraph"); },
    top: () => { toTop(); flash("⤒ Top"); },
    stop: () => { stopAll(); flash("■ Stop"); }
  };
  function command(name) {
    if ($("prompt").hidden) {
      if (!editor.value.trim() || name === "stop" || name.startsWith("scroll")) return;
      startPrompting();
      if (name === "toggle" || name === "play") COMMANDS.play();
      return;
    }
    const scroll = /^scroll:(-?\d+(?:\.\d+)?)$/.exec(name);
    if (scroll) { glide(Math.max(-30, Math.min(30, parseFloat(scroll[1])))); return; }
    // Play/pause (a tap on the watch) while the text is gliding: stop where it is.
    if (glideLeft && name === "toggle") { stopAll(); flash("❚❚ Pause"); return; }
    // Any other command ends a glide first, as if it had run out.
    if (glideLeft && name !== "stop") endGlide();
    if (COMMANDS[name]) COMMANDS[name]();
  }

  // ---------------------------------------------------------------- screens
  async function lockScreen() {
    try { if ("wakeLock" in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request("screen"); wakeLock.onrelease = () => { wakeLock = null; }; } } catch { /* not supported */ }
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden && !$("prompt").hidden) lockScreen(); });

  function startPrompting() {
    if (!editor.value.trim()) return;
    localStorage.setItem("tp.current", editor.value);
    remember(editor.value);
    $("home").hidden = true;
    $("prompt").hidden = false;
    buildScript();
    jumpTo(minOffset(), false);
    pause();
    lockScreen();
    // The reading screen gets its own step in the browser history, so the phone's Back button
    // (or a swipe back) returns to the opening screen instead of leaving the app.
    if (!(history.state && history.state.prompting)) history.pushState({ prompting: true }, "");
  }
  function stopPrompting(fromBack) {
    glideLeft = 0; glideWasPlaying = false;
    pause();
    $("prompt").hidden = true;
    $("home").hidden = false;
    if (wakeLock) { wakeLock.release(); wakeLock = null; }
    if (document.fullscreenElement) document.exitFullscreen();
    if (fromBack !== true && history.state && history.state.prompting) history.back();
  }
  window.addEventListener("popstate", () => { if (!$("prompt").hidden) stopPrompting(true); });
  if (history.state && history.state.prompting) history.replaceState(null, "");
  $("startBtn").onclick = startPrompting;
  $("editBtn").onclick = () => stopPrompting();

  // toolbar
  $("playBtn").onclick = () => toggle();
  $("fasterBtn").onclick = () => changeSpeed(1);
  $("slowerBtn").onclick = () => changeSpeed(-1);
  $("biggerBtn").onclick = () => { const p = keepPlace(); settings.fontSize = Math.min(160, settings.fontSize + 6); saveSettings(); applyLayout(); p(); };
  $("smallerBtn").onclick = () => { const p = keepPlace(); settings.fontSize = Math.max(24, settings.fontSize - 6); saveSettings(); applyLayout(); p(); };
  $("widerBtn").onclick = () => { const p = keepPlace(); settings.column = Math.min(98, settings.column + 6); saveSettings(); applyLayout(); p(); };
  $("narrowerBtn").onclick = () => { const p = keepPlace(); settings.column = Math.max(40, settings.column - 6); saveSettings(); applyLayout(); p(); };
  $("mirrorBtn").onclick = () => { settings.mirror = !settings.mirror; saveSettings(); applyLayout(); };
  $("topBtn").onclick = () => toTop();
  $("guideBtn").onclick = () => {
    settings.guide = settings.guide === "moving" ? "fixed" : "moving";
    saveSettings(); view = offset; viewAnim = null; applyLayout();
    flash(settings.guide === "moving" ? "Red line moves, page turns" : "Red line fixed, text scrolls");
  };
  const canFull = !!(document.documentElement.requestFullscreen);
  $("fullBtn").hidden = !canFull || window.matchMedia("(display-mode: standalone)").matches;
  $("fullBtn").onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {});

  // Keep the same paragraph at the reading line when text size or width changes.
  function keepPlace() {
    if (!paras.length) return () => {};
    const i = currentPara();
    const into = offset - paraTarget(i);
    const h = paras[i].offsetHeight || 1;
    return () => { offset = paraTarget(i) + (into / h) * paras[i].offsetHeight; view = offset; viewAnim = null; render(); };
  }
  window.addEventListener("resize", () => { if (!$("prompt").hidden) { const p = keepPlace(); applyLayout(); p(); } });

  // toolbar hides while text is rolling; any touch brings it back
  let toolbarTimer;
  function showToolbar() {
    const tb = $("toolbar");
    $("showHandle").classList.toggle("dim", playing);
    if (settings.toolbarHidden) return;   // he chose to hide it: stays hidden until he taps the handle
    tb.classList.remove("hide");
    clearTimeout(toolbarTimer);
    // Right after play starts the controls get out of the way after 1 s; after a touch, 2.5 s.
    const fadeMs = performance.now() - playStartedAt < 500 ? 1000 : 2500;
    if (playing) toolbarTimer = setTimeout(() => tb.classList.add("hide"), fadeMs);
  }

  // Hide the controls completely: Hide button, H key, or swipe down on the bar.
  // A small handle stays at the bottom to bring them back.
  function setToolbarHidden(hidden) {
    settings.toolbarHidden = hidden; saveSettings();
    $("toolbar").classList.toggle("away", hidden);
    $("showHandle").hidden = !hidden;
    if (!hidden) showToolbar();
  }
  $("hideBtn").onclick = () => setToolbarHidden(true);
  $("showHandle").onclick = () => setToolbarHidden(false);
  let barSwipe = null;
  $("toolbar").addEventListener("pointerdown", (e) => { barSwipe = e.clientY; });
  $("toolbar").addEventListener("pointerup", (e) => {
    if (barSwipe !== null && e.clientY - barSwipe > 40) setToolbarHidden(true);
    barSwipe = null;
  });
  setToolbarHidden(settings.toolbarHidden);

  // touch / mouse on the text: tap = play/pause, drag = scroll by hand
  let drag = null;
  stage.addEventListener("pointerdown", (e) => { endGlide(); drag = { y: e.clientY, start: offset, moved: false }; });
  stage.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dy = e.clientY - drag.y;
    if (Math.abs(dy) > 8) drag.moved = true;
    if (drag.moved) { anim = null; velocity = 0; scrollBy(drag.start - dy); }
  });
  stage.addEventListener("pointerup", () => {
    if (drag && !drag.moved) { toggle(); }
    drag = null; showToolbar();
  });
  stage.addEventListener("pointercancel", () => { drag = null; });
  stage.addEventListener("wheel", (e) => { e.preventDefault(); anim = null; scrollBy(offset + e.deltaY); }, { passive: false });

  // keyboards and Bluetooth presentation clickers
  document.addEventListener("keydown", (e) => {
    if ($("prompt").hidden || $("remoteDialog").open) return;
    const map = {
      " ": "toggle", "k": "toggle", "Enter": "toggle", "PageDown": "toggle",
      "ArrowUp": "faster", "ArrowDown": "slower",
      "ArrowLeft": "back", "PageUp": "back", "ArrowRight": "fwd",
      "Home": "top", "Escape": null
    };
    if (e.key === "Escape") { stopPrompting(); return; }
    if (e.key === "m") { $("mirrorBtn").click(); return; }
    if (e.key === "h") { setToolbarHidden(!settings.toolbarHidden); return; }
    const cmd = map[e.key];
    if (cmd) { e.preventDefault(); COMMANDS[cmd](); showToolbar(); }
  });

  // ---------------------------------------------------------------- remote link
  let relay = null;
  let remoteStatus = "off";
  let lastRemote = { key: "", at: 0 };
  const STATUS_TEXT = { off: "Remote off", connecting: "Connecting…", online: "Remote ready", error: "Remote error" };

  function setRemoteStatus(s) {
    remoteStatus = s;
    document.querySelectorAll(".chip .dot, .status-line .dot").forEach((d) => { d.className = "dot " + s; });
    $("remoteChipText").textContent = s === "online" && settings.paired ? "Watch connected" : STATUS_TEXT[s];
    document.querySelectorAll(".chipText").forEach((el) => { el.textContent = s === "online" ? "Remote" : STATUS_TEXT[s]; });
    $("remoteStatusText").textContent = s === "online"
      ? (settings.paired ? "Connected" : "Ready. Pair your watch below.")
      : s === "connecting" ? "Connecting to the remote link…" : s === "error" ? "Couldn't join the remote channel. Check config.js." : "Off";
  }

  function onRemote(event, payload) {
    if (event === "cmd" && payload && payload.c) {
      // the watch can occasionally deliver a request twice; ignore exact repeats
      const key = payload.c + ":" + (payload.n || "");
      if (payload.n && key === lastRemote.key && Date.now() - lastRemote.at < 5000) return;
      lastRemote = { key, at: Date.now() };
      if (!settings.paired) { settings.paired = true; saveSettings(); setRemoteStatus(remoteStatus); showPairState(); }   // only the watch sends commands
      command(payload.c);
    } else if (event === "script" && payload && typeof payload.text === "string") {
      const ok = setScript(payload.text);
      if (ok) { toast("New script received from " + (payload.from || "phone") + " ✓", 3500); flash("New script loaded"); }
      relay.send("ack", { id: payload.id, ok, words: editor.value.split(/\s+/).filter(Boolean).length });
    } else if (event === "hello") {
      relay.send("ack", { id: payload.id, ok: true, hello: true });
    }
  }

  function connectRelay() {
    if (relay) relay.close();
    relay = null;
    $("codeOut").textContent = settings.code;
    const url = new URL("send.html", location.href);
    url.searchParams.set("c", settings.code);
    $("sendLink").href = url.href;
    $("sendLink").textContent = url.href;
    drawQr(url.href);
    if (!isConfigured()) { setRemoteStatus("off"); return; }
    relay = new Relay({ code: settings.code, onMessage: onRemote, onStatus: setRemoteStatus });
    relay.connect();
  }

  function drawQr(text) {
    try {
      const qr = window.qrcode(0, "M");
      qr.addData(text); qr.make();
      $("qr").innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
    } catch { $("qr").textContent = ""; }
  }

  // Once a watch is paired the dialog just says so; the code box only comes back to pair another watch.
  function showPairState(askForCode) {
    const paired = settings.paired && !askForCode;
    $("watchPaired").hidden = !paired;
    $("watchPair").hidden = paired;
  }
  function openRemote() {
    $("remoteOff").hidden = isConfigured();
    $("remoteOn").hidden = !isConfigured();
    $("pairInput").value = "";
    showPairState();
    $("remoteDialog").showModal();
  }
  $("repairBtn").onclick = () => { showPairState(true); $("pairInput").focus(); };
  $("remoteChip").onclick = openRemote;
  $("remoteChip2").onclick = openRemote;
  $("phoneBtn").onclick = () => {
    if (!isConfigured()) { openRemote(); return; }
    openRemote();
  };
  $("pairForm").onsubmit = (e) => {
    e.preventDefault();
    const code = normaliseCode($("pairInput").value);
    if (code.length !== 6) { toast("The code is 6 characters — check the watch screen."); return; }
    settings.code = code; settings.paired = true; saveSettings();
    connectRelay();
    $("remoteDialog").close();
    toast("Paired with code " + code + " ✓ — press START on the watch to test.", 4000);
  };
  $("pairInput").addEventListener("input", (e) => { e.target.value = normaliseCode(e.target.value); });

  // ---------------------------------------------------------------- start up
  updateStats();
  renderRecent();
  connectRelay();
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  // exposed for automated tests
  window.__prompter = { command, get offset() { return offset; }, get view() { return view; }, get playing() { return playing; }, settings, setScript, minOffset, maxOffset, lineH };
})();
