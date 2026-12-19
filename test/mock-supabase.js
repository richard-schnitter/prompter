// Local stand-in for Supabase Realtime broadcast, for testing without an account.
// Serves ../web and answers:
//   POST /realtime/v1/api/broadcast   (what the Garmin watch calls)
//   WS   /realtime/v1/websocket       (what the browser pages use, Phoenix vsn 1.0.0)
// Usage: node mock-supabase.js [port]
const http = require("http");
const fs = require("fs");
const path = require("path");
const { WebSocketServer } = require("ws");

const PORT = Number(process.argv[2] || 8787);
const WEB = path.join(__dirname, "..", "web");
const KEY = "test-anon-key";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".png": "image/png", ".webmanifest": "application/manifest+json" };

const channels = new Map(); // topic -> Set<ws>
const log = [];

function deliver(topic, event, payload, except) {
  const members = channels.get(topic) || new Set();
  const msg = JSON.stringify({ topic, event: "broadcast", payload: { type: "broadcast", event, payload }, ref: null });
  for (const ws of members) if (ws !== except && ws.readyState === 1) ws.send(msg);
  log.push({ topic, event, payload });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/realtime/v1/api/broadcast" && req.method === "POST") {
    if (req.headers.apikey !== KEY) { res.writeHead(401); return res.end("bad key"); }
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      try {
        const { messages } = JSON.parse(body);
        for (const m of messages) deliver("realtime:" + m.topic, m.event, m.payload, null);
        res.writeHead(202); res.end();
      } catch { res.writeHead(400); res.end("bad json"); }
    });
    return;
  }
  if (url.pathname === "/__log") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify(log)); }
  if (url.pathname === "/config.js") {
    res.writeHead(200, { "content-type": "text/javascript" });
    return res.end(`window.PROMPTER_CONFIG = { supabaseUrl: "http://localhost:${PORT}", supabaseKey: "${KEY}" };`);
  }
  const file = path.join(WEB, url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname));
  if (!file.startsWith(WEB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});

const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname !== "/realtime/v1/websocket" || url.searchParams.get("apikey") !== KEY || url.searchParams.get("vsn") !== "1.0.0") {
    socket.destroy(); return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws));
});
wss.on("connection", (ws) => {
  ws.on("message", (raw) => {
    const m = JSON.parse(raw);
    const reply = (status) => ws.send(JSON.stringify({ topic: m.topic, event: "phx_reply", payload: { status, response: {} }, ref: m.ref }));
    if (m.event === "phx_join") {
      if (!channels.has(m.topic)) channels.set(m.topic, new Set());
      channels.get(m.topic).add(ws);
      reply("ok");
    } else if (m.event === "heartbeat") {
      reply("ok");
    } else if (m.event === "broadcast") {
      deliver(m.topic, m.payload.event, m.payload.payload, ws);
    }
  });
  ws.on("close", () => { for (const set of channels.values()) set.delete(ws); });
});

server.listen(PORT, () => console.log("mock supabase on http://localhost:" + PORT));
