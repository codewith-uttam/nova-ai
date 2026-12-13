const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

// Load .env without external dependencies
function loadEnv() {
  const envPath = path.join(__dirname, ".env");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadEnv();

const PORT = parseInt(process.env.PORT || "3000", 10);
const PUBLIC_DIR = path.join(__dirname, "public");
const DATA_DIR = path.join(__dirname, "data");
const CHATS_FILE = path.join(DATA_DIR, "chats.json");
const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";

const CURATED_MODELS = [
  {
    id: "gemini-4-hydrogen",
    name: "Gemini 4 Hydrogen",
    badge: "Smartest",
    description: "Best for tough problems, coding & deep thinking",
    supportsThinking: true,
    supportsVision: true,
  },
  {
    id: "gemini-3.8-flash",
    name: "Gemini 3.8 Flash",
    badge: "Balanced",
    description: "Fast, helpful & great for everyday chats",
    supportsThinking: true,
    supportsVision: true,
  },
  {
    id: "gemini-3.5-flash-lite",
    name: "Gemini 3.5 Flash-Lite",
    badge: "Quick",
    description: "Instant replies for simple questions",
    supportsThinking: false,
    supportsVision: true,
  },
  {
    id: "gemini-flash-latest",
    name: "Gemini Flash Latest",
    badge: "Latest",
    description: "Newest everyday Gemini Flash model",
    supportsThinking: true,
    supportsVision: true,
  },
  {
    id: "gemma-4-31b-it",
    name: "Gemma 4 31B",
    badge: "Creative",
    description: "Open model for writing, ideas & reasoning",
    supportsThinking: true,
    supportsVision: false,
  },
];

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

function getServerApiKey() {
  return (process.env.GEMINI_API_KEY || "").trim();
}

function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

function readJsonBody(req, maxBytes = 25 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Request payload too large (max 25MB)"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("Invalid JSON request body"));
      }
    });
    req.on("error", reject);
  });
}

function ensureChatsFile() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(CHATS_FILE)) {
    fs.writeFileSync(CHATS_FILE, "[]", "utf8");
  }
}

function loadChats() {
  ensureChatsFile();
  try {
    const raw = fs.readFileSync(CHATS_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveChats(chats) {
  ensureChatsFile();
  const tmpPath = `${CHATS_FILE}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(chats, null, 2), "utf8");
  fs.renameSync(tmpPath, CHATS_FILE);
}

function buildGeminiPayload(body) {
  const {
    model = "gemini-3.8-flash",
    messages = [],
    systemInstruction = "",
    temperature = 0.7,
    maxOutputTokens = 8192,
    deepThink = false,
    enableSearch = false,
  } = body;

  const isGemma = model.startsWith("gemma-");
  const contents = [];

  for (const msg of messages) {
    const role = msg.role === "assistant" || msg.role === "model" ? "model" : "user";
    const parts = [];

    if (Array.isArray(msg.attachments)) {
      for (const att of msg.attachments) {
        if (att.data && att.mimeType) {
          parts.push({
            inlineData: {
              mimeType: att.mimeType,
              data: att.data,
            },
          });
        } else if (att.textContent) {
          parts.push({
            text: `\n[Attached File: ${att.name || "file"}]\n\`\`\`\n${att.textContent}\n\`\`\`\n`,
          });
        }
      }
    }

    if (typeof msg.text === "string" && msg.text.length > 0) {
      parts.push({ text: msg.text });
    }

    if (parts.length > 0) {
      contents.push({ role, parts });
    }
  }

  // Gemma endpoints do not always support system_instruction field directly;
  // prepend cleanly to the first user message when using Gemma.
  const trimmedSystem = typeof systemInstruction === "string" ? systemInstruction.trim() : "";
  if (isGemma && trimmedSystem && contents.length > 0) {
    const firstUser = contents.find((c) => c.role === "user");
    if (firstUser) {
      firstUser.parts.unshift({
        text: `[System Instructions]\n${trimmedSystem}\n\n[User Message]\n`,
      });
    }
  }

  const payload = {
    contents,
    generationConfig: {
      temperature: Math.min(2, Math.max(0, Number(temperature) || 0.7)),
      maxOutputTokens: Math.min(65536, Math.max(128, Number(maxOutputTokens) || 8192)),
    },
  };

  if (!isGemma && trimmedSystem) {
    payload.systemInstruction = {
      parts: [{ text: trimmedSystem }],
    };
  }

  if (deepThink && !isGemma && !model.includes("flash-lite")) {
    payload.generationConfig.thinkingConfig = {
      includeThoughts: true,
    };
  }

  if (enableSearch && !isGemma) {
    payload.tools = [{ google_search: {} }];
  }

  return payload;
}

function sendSseEvent(res, event, data) {
  if (res.writableEnded) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

async function handleChatStream(req, res) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return sendJson(res, 400, { error: err.message });
  }

  const apiKey = getServerApiKey();
  if (!apiKey) {
    return sendJson(res, 500, {
      error: "AI service is not configured on the server.",
    });
  }

  const model = (body.model || "gemini-3.8-flash").trim();
  const payload = buildGeminiPayload(body);

  if (!payload.contents.length) {
    return sendJson(res, 400, { error: "Message history cannot be empty." });
  }

  const upstreamUrl = `${GEMINI_BASE_URL}/models/${encodeURIComponent(
    model
  )}:streamGenerateContent?alt=sse`;

  const controller = new AbortController();
  req.on("close", () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  });

  let upstreamRes;
  try {
    upstreamRes = await fetch(upstreamUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (err) {
    if (err.name === "AbortError") return;
    return sendJson(res, 502, {
      error: `Failed to connect to Gemini API: ${err.message}`,
    });
  }

  if (!upstreamRes.ok) {
    let errText = "";
    try {
      errText = await upstreamRes.text();
    } catch {
      errText = upstreamRes.statusText;
    }
    let message = `API Error (${upstreamRes.status})`;
    try {
      const parsed = JSON.parse(errText);
      message = parsed.error?.message || message;
    } catch {
      if (errText) message = errText.slice(0, 300);
    }
    return sendJson(res, upstreamRes.status, { error: message });
  }

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });

  const reader = upstreamRes.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || "";

      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr || jsonStr === "[DONE]") continue;

        let chunk;
        try {
          chunk = JSON.parse(jsonStr);
        } catch {
          continue;
        }

        if (chunk.error) {
          sendSseEvent(res, "error", {
            message: chunk.error.message || "Upstream streaming error",
            code: chunk.error.code,
          });
          continue;
        }

        const candidate = chunk.candidates?.[0];
        const parts = candidate?.content?.parts || [];
        for (const part of parts) {
          if (part.thought && typeof part.text === "string") {
            sendSseEvent(res, "delta", { type: "thought", text: part.text });
          } else if (typeof part.text === "string" && part.text.length > 0) {
            sendSseEvent(res, "delta", { type: "text", text: part.text });
          } else if (part.inlineData?.data) {
            sendSseEvent(res, "delta", {
              type: "image",
              mimeType: part.inlineData.mimeType || "image/png",
              data: part.inlineData.data,
            });
          }
        }

        if (candidate?.groundingMetadata) {
          sendSseEvent(res, "grounding", candidate.groundingMetadata);
        }

        if (chunk.usageMetadata) {
          sendSseEvent(res, "usage", chunk.usageMetadata);
        }
      }
    }

    sendSseEvent(res, "done", { ok: true });
  } catch (err) {
    if (err.name !== "AbortError") {
      sendSseEvent(res, "error", { message: err.message || "Stream interrupted" });
    }
  } finally {
    if (!res.writableEnded) res.end();
  }
}

async function handleModels(req, res, urlObj) {
  const includeAll = urlObj.searchParams.get("all") === "true";
  if (!includeAll) {
    return sendJson(res, 200, { models: CURATED_MODELS });
  }

  const apiKey = getServerApiKey();
  if (!apiKey) {
    return sendJson(res, 200, { models: CURATED_MODELS });
  }

  try {
    const upstream = await fetch(`${GEMINI_BASE_URL}/models?pageSize=100`, {
      headers: { "x-goog-api-key": apiKey },
    });
    if (!upstream.ok) {
      return sendJson(res, 200, { models: CURATED_MODELS });
    }
    const data = await upstream.json();
    const curatedIds = new Set(CURATED_MODELS.map((m) => m.id));
    const discovered = (data.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
      .map((m) => {
        const id = m.name.replace(/^models\//, "");
        return {
          id,
          name: m.displayName || id,
          badge: curatedIds.has(id) ? CURATED_MODELS.find((c) => c.id === id).badge : "API",
          description: m.description || `Input limit: ${m.inputTokenLimit || "?"} tokens`,
          supportsThinking: id.includes("gemini-3") || id.includes("gemini-4") || id.includes("2.5"),
          supportsVision: !id.startsWith("gemma-"),
        };
      });

    // Keep curated models first, then remaining discovered models
    const merged = [
      ...CURATED_MODELS,
      ...discovered.filter((d) => !curatedIds.has(d.id)),
    ];
    return sendJson(res, 200, { models: merged });
  } catch {
    return sendJson(res, 200, { models: CURATED_MODELS });
  }
}

function serveStatic(req, res, pathname) {
  const safePath = pathname === "/" ? "/index.html" : pathname;
  const resolved = path.resolve(PUBLIC_DIR, `.${safePath}`);
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }

  fs.stat(resolved, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("Not Found");
    }
    const ext = path.extname(resolved).toLowerCase();
    const mime = MIME_TYPES[ext] || "application/octet-stream";
    res.writeHead(200, {
      "Content-Type": mime,
      "Cache-Control": "no-cache",
    });
    fs.createReadStream(resolved).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const pathname = urlObj.pathname;

  // API routes
  if (pathname === "/api/health" && req.method === "GET") {
    const key = getServerApiKey();
    return sendJson(res, 200, {
      ok: true,
      ready: Boolean(key),
      defaultModel: "gemini-3.8-flash",
    });
  }

  if (pathname === "/api/models" && req.method === "GET") {
    return handleModels(req, res, urlObj);
  }

  if (pathname === "/api/chat" && req.method === "POST") {
    return handleChatStream(req, res);
  }

  if (pathname === "/api/chats" && req.method === "GET") {
    return sendJson(res, 200, { chats: loadChats() });
  }

  if (pathname === "/api/chats" && req.method === "POST") {
    try {
      const body = await readJsonBody(req);
      if (Array.isArray(body.chats)) {
        saveChats(body.chats);
        return sendJson(res, 200, { ok: true, count: body.chats.length });
      }
      if (body.chat && body.chat.id) {
        const chats = loadChats();
        const idx = chats.findIndex((c) => c.id === body.chat.id);
        if (idx >= 0) chats[idx] = body.chat;
        else chats.unshift(body.chat);
        saveChats(chats);
        return sendJson(res, 200, { ok: true });
      }
      return sendJson(res, 400, { error: "Invalid chats payload" });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  if (pathname === "/api/chats" && req.method === "DELETE") {
    saveChats([]);
    return sendJson(res, 200, { ok: true });
  }

  if (pathname.startsWith("/api/chats/") && req.method === "DELETE") {
    const id = decodeURIComponent(pathname.slice("/api/chats/".length));
    const chats = loadChats().filter((c) => c.id !== id);
    saveChats(chats);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "GET" || req.method === "HEAD") {
    return serveStatic(req, res, pathname);
  }

  res.writeHead(405, { "Content-Type": "text/plain" });
  res.end("Method Not Allowed");
});

server.listen(PORT, () => {
  console.log(`Nova AI running at http://localhost:${PORT}`);
  console.log(`AI Service status: ${getServerApiKey() ? "Configured" : "Missing"}`);
});
