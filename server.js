
import http from "node:http";
import express from "express";
import multer from "multer";
import { WebSocketServer, WebSocket } from "ws";

const app = express();
const PORT = process.env.PORT || 3000;
const AUTH_TOKEN = process.env.BRIDGE_TOKEN || "";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 }
});

let currentScript = {
  filename: "none.txt",
  content: "",
  updatedAt: null
};

function isAuthorized(req) {
  if (!AUTH_TOKEN) return true;

  const token = req.headers["x-bridge-token"];
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

  return token === AUTH_TOKEN || url.searchParams.get("token") === AUTH_TOKEN;
}

app.use(express.json({ limit: "2mb" }));

app.use((req, res, next) => {
  if (req.path === "/health") return next();

  if (!isAuthorized(req)) {
    return res.status(401).json({
      ok: false,
      error: "Unauthorized"
    });
  }

  next();
});

app.get("/health", (_req, res) => res.send("OK"));

app.get("/api/state", (_req, res) => {
  const connectedClients = [...wss.clients]
    .filter(c => c.readyState === WebSocket.OPEN).length;

  res.json({
    ok: true,
    connectedClients,
    script: currentScript
  });
});

app.post("/api/upload", upload.single("file"), (req, res) => {
  if (!req.file) {
    return res.status(400).json({
      ok: false,
      error: "No file uploaded"
    });
  }

  currentScript = {
    filename: req.file.originalname || "script.txt",
    content: req.file.buffer.toString("utf8"),
    updatedAt: new Date().toISOString()
  };

  res.json({ ok: true, script: currentScript });
});

app.post("/api/save-text", (req, res) => {
  const { filename, content } = req.body || {};

  if (typeof content !== "string") {
    return res.status(400).json({
      ok: false,
      error: "Content must be a string"
    });
  }

  currentScript = {
    filename: filename?.trim() || "script.txt",
    content,
    updatedAt: new Date().toISOString()
  };

  res.json({ ok: true, script: currentScript });
});

app.post("/api/execute", (req, res) => {
  if (!currentScript.content.trim()) {
    return res.status(400).json({
      ok: false,
      error: "Loaded script is empty"
    });
  }

  const payload = JSON.stringify({
    type: "EXECUTE_SCRIPT",
    filename: currentScript.filename,
    script: currentScript.content,
    sentAt: new Date().toISOString()
  });

  let sentCount = 0;

  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
      sentCount++;
    }
  }

  res.json({
    ok: true,
    sentCount,
    filename: currentScript.filename
  });
});

// ARCANE CONTROL PANEL
app.get("/", (_req, res) => {
  res.type("html").send(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>ARCANE</title>

<style>
:root {
  --bg:#070b14;
  --panel:#0d1422;
  --panel2:#101c30;
  --blue:#397aff;
  --blue2:#2359d9;
  --text:#e8efff;
  --muted:#7486a6;
  --border:#1c2d49;
  --green:#48d6a0;
}

* {
  box-sizing:border-box;
}

body {
  margin:0;
  background:var(--bg);
  color:var(--text);
  font-family:Inter,system-ui,sans-serif;
  min-height:100vh;
}

button,input,textarea {
  font:inherit;
}

.shell {
  width:min(1100px,calc(100% - 32px));
  margin:auto;
  padding:35px 0;
}

header {
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:15px;
  padding-bottom:25px;
  border-bottom:1px solid var(--border);
}

.brand {
  display:flex;
  align-items:center;
  gap:14px;
}

.logo {
  width:65px;
  height:65px;
}

.brand h1 {
  margin:0;
  font-size:23px;
  letter-spacing:5px;
}

.brand p {
  margin:5px 0 0;
  color:var(--muted);
  font-size:10px;
  letter-spacing:2px;
}

.connection {
  display:flex;
  align-items:center;
  gap:9px;
  padding:10px 14px;
  border:1px solid var(--border);
  border-radius:30px;
  background:var(--panel);
  font-size:12px;
}

.dot {
  width:8px;
  height:8px;
  border-radius:50%;
  background:#d9a64c;
}

.dot.online {
  background:var(--green);
  box-shadow:0 0 10px var(--green);
}

.stats {
  display:grid;
  grid-template-columns:1fr 1fr 1fr;
  gap:13px;
  margin:22px 0;
}

.card {
  background:var(--panel);
  border:1px solid var(--border);
  border-radius:13px;
  padding:18px;
}

.card small {
  color:var(--muted);
  font-size:10px;
  letter-spacing:1.5px;
  font-weight:700;
}

.card h2 {
  margin:10px 0 0;
  font-size:24px;
}

.workspace {
  display:grid;
  grid-template-columns:minmax(0,1fr) 280px;
  gap:15px;
}

.panel {
  background:var(--panel);
  border:1px solid var(--border);
  border-radius:14px;
  overflow:hidden;
}

.panel-head {
  padding:19px;
  border-bottom:1px solid var(--border);
}

.panel-head h3 {
  margin:0;
  font-size:15px;
}

.panel-head p {
  margin:6px 0 0;
  color:var(--muted);
  font-size:11px;
}

.filebar {
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:10px;
  padding:13px;
  margin:16px;
  background:#080f1c;
  border:1px solid var(--border);
  border-radius:9px;
}

.filebar strong {
  font-size:12px;
  overflow:hidden;
  text-overflow:ellipsis;
}

textarea {
  display:block;
  width:calc(100% - 32px);
  height:390px;
  margin:0 16px;
  padding:16px;
  resize:vertical;
  outline:none;
  border:1px solid var(--border);
  border-radius:10px;
  background:#080e19;
  color:#d8e6ff;
  font:12px/1.8 monospace;
  tab-size:2;
}

textarea:focus {
  border-color:var(--blue);
  box-shadow:0 0 0 3px #397aff18;
}

.actions {
  display:flex;
  gap:9px;
  padding:16px;
}

button {
  border:0;
  cursor:pointer;
  border-radius:8px;
  padding:11px 15px;
  font-size:12px;
  font-weight:750;
  transition:.15s;
}

button:hover {
  filter:brightness(1.15);
  transform:translateY(-1px);
}

button:disabled {
  opacity:.5;
  cursor:wait;
  transform:none;
}

.primary {
  background:linear-gradient(135deg,var(--blue),var(--blue2));
  color:white;
}

.secondary {
  background:var(--panel2);
  color:#cbd9f2;
  border:1px solid var(--border);
}

.execute {
  flex:1;
}

.sidebar {
  display:flex;
  flex-direction:column;
  gap:13px;
}

.side-content {
  padding:17px;
}

label {
  display:block;
  margin-bottom:8px;
  color:var(--muted);
  font-size:11px;
}

input {
  width:100%;
  padding:11px;
  color:var(--text);
  background:#080e19;
  border:1px solid var(--border);
  border-radius:8px;
  outline:none;
}

input:focus {
  border-color:var(--blue);
}

.token-row {
  display:flex;
  gap:6px;
}

.token-row button {
  padding:0 11px;
}

.log {
  display:flex;
  flex-direction:column;
  gap:12px;
  max-height:230px;
  overflow:auto;
}

.log-item {
  font-size:11px;
  color:#b6c5df;
  line-height:1.5;
  border-bottom:1px solid var(--border);
  padding-bottom:10px;
}

.log-item small {
  display:block;
  color:var(--muted);
  margin-top:4px;
}

footer {
  text-align:center;
  color:#526582;
  font-size:10px;
  padding:25px;
  letter-spacing:2px;
}

@media(max-width:750px) {
  .shell {
    width:calc(100% - 22px);
    padding-top:18px;
  }

  .workspace {
    grid-template-columns:1fr;
  }

  .stats {
    grid-template-columns:1fr 1fr;
  }

  .stats .card:last-child {
    grid-column:span 2;
  }

  textarea {
    height:330px;
  }

  .actions {
    display:grid;
    grid-template-columns:1fr 1fr;
  }

  .execute {
    grid-column:span 2;
  }

  .brand h1 {
    font-size:19px;
  }

  .logo {
    width:48px;
    height:48px;
  }
}
</style>
</head>

<body>
<div class="shell">

<header>
  <div class="brand">
    <svg class="logo" viewBox="0 0 100 100" fill="none">
      <path d="M50 8 L91 82 H70 L50 44 L30 82 H9 Z"
        stroke="#4384ff" stroke-width="7"
        stroke-linejoin="miter"/>
      <path d="M50 44 L66 73 H34 Z"
        fill="#4384ff"/>
      <path d="M13 91 H87"
        stroke="#4384ff" stroke-width="3"/>
    </svg>

    <div>
      <h1>ARCANE</h1>
      <p>CONTROL CENTER</p>
    </div>
  </div>

  <div class="connection">
    <span class="dot" id="connectionDot"></span>
    <span id="connectionText">Connecting...</span>
  </div>
</header>

<section class="stats">
  <div class="card">
    <small>CONNECTED CLIENTS</small>
    <h2 id="clientCount">0</h2>
  </div>

  <div class="card">
    <small>ACTIVE SCRIPT</small>
    <h2 id="activeFile" style="font-size:15px">none.txt</h2>
  </div>

  <div class="card">
    <small>EDITOR CHARACTERS</small>
    <h2 id="charCount">0</h2>
  </div>
</section>

<div class="workspace">

  <section class="panel">
    <div class="panel-head">
      <h3>Script Editor</h3>
      <p>Manage your loaded script.</p>
    </div>

    <div class="filebar">
      <strong id="fileLabel">none.txt</strong>
      <label style="margin:0;cursor:pointer;color:#75a0ff">
        Upload file
        <input id="fileInput" type="file"
          accept=".txt,text/plain" hidden>
      </label>
    </div>

    <textarea id="editor"
      spellcheck="false"
      placeholder="Paste your script here..."></textarea>

    <div class="actions">
      <button class="secondary" id="saveBtn">
        Save Script
      </button>

      <button class="primary execute" id="execBtn">
        Execute Script
      </button>
    </div>
  </section>

  <aside class="sidebar">

    <section class="panel">
      <div class="panel-head">
        <h3>Configuration</h3>
        <p>Bridge authentication</p>
      </div>

      <div class="side-content">
        <label>BRIDGE TOKEN</label>

        <div class="token-row">
          <input id="tokenInput"
            type="password"
            placeholder="Enter token">

          <button class="secondary" id="toggleToken">
            Show
          </button>
        </div>

        <button class="secondary"
          id="refreshBtn"
          style="width:100%;margin-top:13px">
          Refresh State
        </button>
      </div>
    </section>

    <section class="panel">
      <div class="panel-head">
        <h3>Activity</h3>
        <p>Recent events</p>
      </div>

      <div class="side-content">
        <div class="log" id="activityLog">
          <div class="log-item">ARCANE initialized</div>
        </div>
      </div>
    </section>

  </aside>
</div>

<footer>ARCANE CONTROL CENTER</footer>
</div>

<script>
const $ = id => document.getElementById(id);

const editor = $("editor");
const token = $("tokenInput");
const fileName = { value: "payload.txt" };

let busy = false;

function authHeaders(extra = {}) {
  const headers = { ...extra };

  if (token.value.trim()) {
    headers["x-bridge-token"] = token.value.trim();
  }

  return headers;
}

function log(message) {
  const item = document.createElement("div");
  item.className = "log-item";
  item.textContent = message;

  const time = document.createElement("small");
  time.textContent = new Date().toLocaleTimeString();

  item.appendChild(time);
  $("activityLog").prepend(item);

  while ($("activityLog").children.length > 20) {
    $("activityLog").lastChild.remove();
  }
}

function updateCounts() {
  $("charCount").textContent = editor.value.length;
}

editor.addEventListener("input", updateCounts);

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: authHeaders(options.headers || {})
  });

  const data = await response.json();

  if (!response.ok || !data.ok) {
    throw new Error(data.error || response.statusText);
  }

  return data;
}

async function refreshState(silent = false) {
  try {
    const data = await api("/api/state");

    $("clientCount").textContent = data.connectedClients;
    $("activeFile").textContent = data.script.filename;
    $("fileLabel").textContent = data.script.filename;

    $("connectionDot").classList.toggle(
      "online",
      data.connectedClients > 0
    );

    $("connectionText").textContent =
      data.connectedClients > 0
        ? "Client Connected"
        : "No Clients";

    if (document.activeElement !== editor) {
      editor.value = data.script.content || "";
      updateCounts();
    }

    if (!silent) log("State refreshed");

  } catch (error) {
    $("connectionDot").classList.remove("online");
    $("connectionText").textContent = "Connection Error";

    if (!silent) log("Refresh failed: " + error.message);
  }
}

async function saveScript() {
  return api("/api/save-text", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      filename: fileName.value,
      content: editor.value
    })
  });
}

$("fileInput").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;

  try {
    const form = new FormData();
    form.append("file", file);

    const data = await api("/api/upload", {
      method: "POST",
      body: form
    });

    fileName.value = data.script.filename;
    editor.value = data.script.content;

    $("fileLabel").textContent = file.name;
    updateCounts();

    log("Uploaded " + file.name);
  } catch (error) {
    log("Upload failed: " + error.message);
  }

  event.target.value = "";
});

$("saveBtn").addEventListener("click", async () => {
  if (busy) return;

  busy = true;
  $("saveBtn").disabled = true;

  try {
    const data = await saveScript();
    log("Saved " + data.script.filename);
  } catch (error) {
    log("Save failed: " + error.message);
  }

  busy = false;
  $("saveBtn").disabled = false;
  refreshState(true);
});

$("execBtn").addEventListener("click", async () => {
  if (busy) return;

  if (!editor.value.trim()) {
    log("Editor is empty");
    return;
  }

  busy = true;
  $("execBtn").disabled = true;

  try {
    await saveScript();

    const data = await api("/api/execute", {
      method: "POST"
    });

    log(
      "Sent " + data.filename +
      " to " + data.sentCount + " client(s)"
    );
  } catch (error) {
    log("Request failed: " + error.message);
  }

  busy = false;
  $("execBtn").disabled = false;
  refreshState(true);
});

$("refreshBtn").addEventListener("click", () => {
  refreshState();
});

$("toggleToken").addEventListener("click", () => {
  const hidden = token.type === "password";

  token.type = hidden ? "text" : "password";
  $("toggleToken").textContent = hidden ? "Hide" : "Show";
});

token.addEventListener("change", () => refreshState());

refreshState(true);
setInterval(() => refreshState(true), 15000);
</script>

</body>
</html>`);
});

// WEBSOCKET SERVER

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

server.on("upgrade", (req, socket, head) => {
  const url = new URL(
    req.url || "/",
    `http://${req.headers.host || "localhost"}`
  );

  if (url.pathname !== "/ws") {
    socket.destroy();
    return;
  }

  if (!isAuthorized(req)) {
    socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, ws => {
    wss.emit("connection", ws, req);
  });
});

wss.on("connection", ws => {
  ws.isAlive = true;

  ws.on("pong", () => {
    ws.isAlive = true;
  });

  ws.send(JSON.stringify({
    type: "CONNECTED",
    message: "Bridge ready"
  }));
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }

    ws.isAlive = false;
    ws.ping();
  }
}, 25000);

server.on("close", () => clearInterval(heartbeat));

server.listen(PORT, () => {
  console.log("ARCANE bridge listening on port " + PORT);
});
