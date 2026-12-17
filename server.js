import http from "node:http";
import express from "express";
import multer from "multer";
import { WebSocketServer, WebSocket } from "ws";

const app = express();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 } // 2 MB max
});

const PORT = process.env.PORT || 3000;
const AUTH_TOKEN = process.env.BRIDGE_TOKEN || ""; // Optional: set in Render Env Vars

let currentScript = {
  filename: "none.txt",
  content: "",
  updatedAt: null
};

function isAuthorized(req) {
  if (!AUTH_TOKEN) return true;
  const headerToken = req.headers["x-bridge-token"];
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const queryToken = url.searchParams.get("token");
  return headerToken === AUTH_TOKEN || queryToken === AUTH_TOKEN;
}

app.use(express.json({ limit: "2mb" }));

app.use((req, res, next) => {
  if (req.path === "/health") return next();
  if (!isAuthorized(req)) {
    return res.status(401).json({ ok: false, error: "Unauthorized" });
  }
  next();
});

app.get("/health", (_req, res) => {
  res.status(200).send("OK");
});

app.get("/api/state", (_req, res) => {
  const connectedClients = [...wss.clients].filter((c) => c.readyState === WebSocket.OPEN).length;
  res.json({
    ok: true,
    connectedClients,
    script: currentScript
  });
});

// Upload a .txt file
app.post("/api/upload", upload.single("file"), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ ok: false, error: "No file uploaded" });
  }
  currentScript = {
    filename: req.file.originalname || "script.txt",
    content: req.file.buffer.toString("utf8"),
    updatedAt: new Date().toISOString()
  };
  res.json({ ok: true, script: currentScript });
});

// Save raw text directly from the UI
app.post("/api/save-text", (req, res) => {
  const { filename, content } = req.body || {};
  if (typeof content !== "string") {
    return res.status(400).json({ ok: false, error: "Content must be a string" });
  }
  currentScript = {
    filename: (typeof filename === "string" && filename.trim()) || "script.txt",
    content,
    updatedAt: new Date().toISOString()
  };
  res.json({ ok: true, script: currentScript });
});

// Trigger execution: reads stored script content and pushes over WebSocket
app.post("/api/execute", (req, res) => {
  if (!currentScript.content.trim()) {
    return res.status(400).json({ ok: false, error: "Loaded script is empty" });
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

// Simple control panel UI
app.get("/", (_req, res) => {
  res.type("html").send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Render WS Script Bridge</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 760px; margin: 2rem auto; padding: 0 1rem; background: #0f172a; color: #e2e8f0; }
    textarea { width: 100%; height: 240px; background: #1e293b; color: #f8fafc; border: 1px solid #334155; border-radius: 8px; padding: 0.75rem; font-family: monospace; }
    .row { display: flex; gap: 0.75rem; flex-wrap: wrap; margin: 0.75rem 0; align-items: center; }
    button { background: #2563eb; color: white; border: none; padding: 0.6rem 1rem; border-radius: 6px; cursor: pointer; font-weight: 600; }
    button.exec { background: #16a34a; }
    input[type="text"], input[type="password"] { background: #1e293b; color: #f8fafc; border: 1px solid #334155; border-radius: 6px; padding: 0.5rem; }
    pre { background: #020617; padding: 0.75rem; border-radius: 8px; overflow-x: auto; border: 1px solid #1e293b; }
  </style>
</head>
<body>
  <h2>Render WebSocket Script Bridge</h2>
  <p id="status">Checking connection state...</p>

  <div class="row">
    <input type="password" id="tokenInput" placeholder="BRIDGE_TOKEN (if set)" />
    <input type="text" id="fileNameInput" value="payload.txt" />
    <input type="file" id="txtFileInput" accept=".txt,text/plain" />
  </div>

  <textarea id="scriptEditor" placeholder="Upload a .txt file or paste script code here..."></textarea>

  <div class="row">
    <button id="saveBtn">Save Script</button>
    <button id="execBtn" class="exec">Execute on Connected WS</button>
    <button id="refreshBtn">Refresh State</button>
  </div>

  <pre id="log">Ready.</pre>

  <script>
    const logEl = document.getElementById("log");
    const statusEl = document.getElementById("status");
    const editorEl = document.getElementById("scriptEditor");
    const fileNameEl = document.getElementById("fileNameInput");
    const tokenEl = document.getElementById("tokenInput");

    const log = (msg) => { logEl.textContent = msg; };
    const headers = (extra = {}) => {
      const h = { ...extra };
      if (tokenEl.value.trim()) h["x-bridge-token"] = tokenEl.value.trim();
      return h;
    };

    async function refreshState() {
      const res = await fetch("/api/state", { headers: headers() });
      const data = await res.json();
      if (!data.ok) return log("Error: " + (data.error || res.status));
      statusEl.textContent = \`Connected WS clients: \${data.connectedClients} | Active file: \${data.script.filename}\`;
      fileNameEl.value = data.script.filename || "payload.txt";
      editorEl.value = data.script.content || "";
    }

    document.getElementById("txtFileInput").addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/upload", { method: "POST", headers: headers(), body: form });
      const data = await res.json();
      if (data.ok) {
        fileNameEl.value = data.script.filename;
        editorEl.value = data.script.content;
        log("Uploaded " + data.script.filename);
      } else {
        log("Upload failed: " + data.error);
      }
      refreshState();
    });

    document.getElementById("saveBtn").addEventListener("click", async () => {
      const res = await fetch("/api/save-text", {
        method: "POST",
        headers: headers({ "Content-Type": "application/json" }),
        body: JSON.stringify({ filename: fileNameEl.value, content: editorEl.value })
      });
      const data = await res.json();
      log(data.ok ? "Saved " + data.script.filename : "Save failed: " + data.error);
      refreshState();
    });

    document.getElementById("execBtn").addEventListener("click", async () => {
      await fetch("/api/save-text", {
        method: "POST",
        headers: headers({ "Content-Type": "application/json" }),
        body: JSON.stringify({ filename: fileNameEl.value, content: editorEl.value })
      });
      const res = await fetch("/api/execute", { method: "POST", headers: headers() });
      const data = await res.json();
      log(data.ok ? \`Sent \${data.filename} to \${data.sentCount} connected client(s).\` : "Execute failed: " + data.error);
      refreshState();
    });

    document.getElementById("refreshBtn").addEventListener("click", refreshState);
    refreshState();
  </script>
</body>
</html>`);
});

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  if (url.pathname !== "/ws") {
    socket.destroy();
    return;
  }
  if (!isAuthorized(req)) {
    socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit("connection", ws, req);
  });
});

wss.on("connection", (ws) => {
  ws.isAlive = true;
  ws.on("pong", () => { ws.isAlive = true; });
  ws.send(JSON.stringify({ type: "CONNECTED", message: "Bridge ready" }));
});

// Keep Render reverse proxy from dropping idle WebSocket connections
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

wss.on("close", () => clearInterval(heartbeat));

server.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
