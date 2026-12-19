(function () {
  const $ = (id) => document.getElementById(id);
  const { Relay, normaliseCode, isConfigured } = window.PrompterRelay;
  const { clean, fileToText } = window.ScriptFile;

  const text = $("text");
  let relay = null;
  let waiting = null; // {id, timer}

  function status(msg, kind) { const s = $("status"); s.textContent = msg; s.className = kind || ""; }
  function stats() {
    const words = text.value.split(/\s+/).filter(Boolean).length;
    $("stats").textContent = words + " words";
    $("sendBtn").disabled = words === 0 || !relay;
  }
  text.addEventListener("input", stats);

  function connect(code) {
    if (relay) relay.close();
    localStorage.setItem("tp.sendCode", code);
    $("codeLabel").textContent = code;
    $("codeForm").hidden = true; $("codeHelp").hidden = true;
    relay = new Relay({
      code,
      onStatus: (s) => {
        $("dot").className = "dot " + s;
        if (s === "online") relay.send("hello", { id: "hello" });
      },
      onMessage: (event, p) => {
        if (event !== "ack") return;
        if (p.hello) { status("Prompter found ✓ — ready to send.", "ok"); return; }
        if (waiting && p.id === waiting.id) {
          clearTimeout(waiting.timer); waiting = null;
          status(p.ok ? "On the prompter ✓ (" + p.words + " words)" : "The prompter couldn't load that text.", p.ok ? "ok" : "bad");
          $("sendBtn").disabled = false;
        }
      }
    });
    relay.connect();
    stats();
  }

  function askForCode() {
    $("codeForm").hidden = false; $("codeHelp").hidden = false;
    $("codeLabel").textContent = "not connected";
  }

  $("codeForm").onsubmit = (e) => {
    e.preventDefault();
    const code = normaliseCode($("codeInput").value);
    if (code.length !== 6) { status("The code is 6 characters.", "bad"); return; }
    connect(code);
  };
  $("codeInput").addEventListener("input", (e) => { e.target.value = normaliseCode(e.target.value); });

  $("pasteBtn").onclick = async () => {
    try { text.value = clean(await navigator.clipboard.readText()); stats(); }
    catch { text.focus(); status("Press and hold in the box, then tap Paste.", "wait"); }
  };
  $("openBtn").onclick = () => $("fileInput").click();
  $("fileInput").onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    try { text.value = await fileToText(f); stats(); }
    catch (err) { status(err.message, "bad"); }
  };

  $("sendBtn").onclick = () => {
    const body = clean(text.value);
    if (!body || !relay) return;
    if (new Blob([body]).size > 200000) { status("That script is very long (over 200 KB). Split it in two.", "bad"); return; }
    const id = Math.random().toString(36).slice(2);
    $("sendBtn").disabled = true;
    status("Sending…", "wait");
    relay.send("script", { id, text: body, from: /iPhone|Android/.test(navigator.userAgent) ? "phone" : "computer" });
    waiting = {
      id,
      timer: setTimeout(() => {
        waiting = null; $("sendBtn").disabled = false;
        status("Sent, but the prompter didn't answer. Is it open on the iPad with the same code?", "bad");
      }, 6000)
    };
  };

  if (!isConfigured()) {
    status("The remote link isn't set up yet (config.js).", "bad");
    $("codeLabel").textContent = "off";
  } else {
    const fromUrl = normaliseCode(new URLSearchParams(location.search).get("c"));
    const code = fromUrl.length === 6 ? fromUrl : normaliseCode(localStorage.getItem("tp.sendCode"));
    if (code.length === 6) connect(code); else askForCode();
  }
  stats();
})();
