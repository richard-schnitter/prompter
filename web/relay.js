// Minimal Supabase Realtime "broadcast" client (Phoenix protocol, vsn 1.0.0).
// Every device that uses the same pairing code joins the channel "tp-<CODE>".
// The watch sends with the REST endpoint; browsers use this websocket client.

(function () {
  const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L

  function makeCode() {
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => CODE_CHARS[b % CODE_CHARS.length]).join("");
  }

  function normaliseCode(raw) {
    return String(raw || "").toUpperCase().split("")
      .filter((ch) => CODE_CHARS.includes(ch))
      .join("").slice(0, 6);
  }

  function isConfigured() {
    const c = window.PROMPTER_CONFIG || {};
    return Boolean(c.supabaseUrl && c.supabaseKey);
  }

  class Relay {
    // onMessage(event, payload) for messages from other devices.
    // onStatus("off" | "connecting" | "online" | "error")
    constructor({ code, onMessage, onStatus }) {
      this.code = code;
      this.onMessage = onMessage || (() => {});
      this.onStatus = onStatus || (() => {});
      this.ref = 0;
      this.ws = null;
      this.joined = false;
      this.retry = 0;
      this.closed = false;
      this.heartbeat = null;
      this.pending = [];
    }

    get topic() { return "realtime:tp-" + this.code; }

    connect() {
      if (!isConfigured()) { this.onStatus("off"); return; }
      const { supabaseUrl, supabaseKey } = window.PROMPTER_CONFIG;
      const url = supabaseUrl.replace(/^http/, "ws").replace(/\/$/, "") +
        "/realtime/v1/websocket?apikey=" + encodeURIComponent(supabaseKey) + "&vsn=1.0.0";
      this.onStatus("connecting");
      const ws = new WebSocket(url);
      this.ws = ws;
      ws.onopen = () => {
        this.retry = 0;
        const payload = {
          config: { broadcast: { self: false, ack: false }, presence: { key: "" }, private: false }
        };
        if (supabaseKey.startsWith("eyJ")) payload.access_token = supabaseKey;
        this.push(this.topic, "phx_join", payload, (reply) => {
          if (reply.status === "ok") {
            this.joined = true;
            this.onStatus("online");
            this.pending.splice(0).forEach((m) => this.send(m.event, m.payload));
          } else {
            this.onStatus("error");
          }
        });
        this.heartbeat = setInterval(() => this.push("phoenix", "heartbeat", {}), 25000);
      };
      ws.onmessage = (e) => {
        let msg;
        try { msg = JSON.parse(e.data); } catch { return; }
        if (msg.event === "phx_reply" && this.callbacks && this.callbacks[msg.ref]) {
          this.callbacks[msg.ref](msg.payload || {});
          delete this.callbacks[msg.ref];
          return;
        }
        if (msg.topic === this.topic && msg.event === "broadcast" && msg.payload) {
          this.onMessage(msg.payload.event, msg.payload.payload || {});
        }
        if (msg.topic === this.topic && (msg.event === "phx_error" || msg.event === "phx_close")) {
          ws.close();
        }
      };
      ws.onclose = () => {
        clearInterval(this.heartbeat);
        this.joined = false;
        if (this.closed) return;
        this.onStatus("connecting");
        const delay = Math.min(15000, 1000 * Math.pow(2, this.retry++));
        setTimeout(() => { if (!this.closed) this.connect(); }, delay);
      };
      ws.onerror = () => { /* onclose handles the retry */ };
    }

    push(topic, event, payload, cb) {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
      const ref = String(++this.ref);
      if (cb) { this.callbacks = this.callbacks || {}; this.callbacks[ref] = cb; }
      this.ws.send(JSON.stringify({ topic, event, payload, ref }));
      return true;
    }

    send(event, payload) {
      if (!this.joined) { this.pending.push({ event, payload }); return; }
      this.push(this.topic, "broadcast", { type: "broadcast", event, payload });
    }

    close() {
      this.closed = true;
      clearInterval(this.heartbeat);
      if (this.ws) this.ws.close();
    }
  }

  window.PrompterRelay = { Relay, makeCode, normaliseCode, isConfigured };
})();
