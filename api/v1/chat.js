const MAX_MESSAGES = 30;
const MAX_MESSAGE_CHARS = 12000;
const TIMEOUT_MS = 20000;

function json(res, status, body) {
  return res.status(status).json(body);
}

function getProviders() {
  return (process.env.AI_PROVIDER_ORDER || "groq,gemini,openai,selfhosted")
    .split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
}

function getMessages(input) {
  if (!Array.isArray(input) || input.length < 1 || input.length > MAX_MESSAGES) {
    throw new Error("messages must be an array containing 1 to 30 messages");
  }
  return input.map(m => {
    if (!m || !["system", "user", "assistant"].includes(m.role) ||
        typeof m.content !== "string" || !m.content.trim() ||
        m.content.length > MAX_MESSAGE_CHARS) {
      throw new Error("Each message needs a valid role and non-empty text content (max 12000 chars)");
    }
    return { role: m.role, content: m.content };
  });
}

async function postJson(url, headers, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error("provider request failed");
    error.status = response.status;
    error.retryAfter = response.headers.get("retry-after");
    throw error;
  }
  return data;
}

async function callOpenAICompatible({ baseUrl, apiKey, model, messages }) {
  const data = await postJson(
    baseUrl.replace(/\/$/, "") + "/chat/completions",
    apiKey ? { authorization: `Bearer ${apiKey}` } : {},
    { model, messages, temperature: 0.7 }
  );
  const text = data?.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text.trim()) throw new Error("empty provider response");
  return text;
}

async function callGemini(messages) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("provider not configured");
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const system = messages.filter(m => m.role === "system").map(m => m.content).join("\n");
  const contents = messages.filter(m => m.role !== "system").map(m => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }]
  }));
  const data = await postJson(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`,
    {},
    {
      ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
      contents,
      generationConfig: { temperature: 0.7 }
    }
  );
  const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("");
  if (typeof text !== "string" || !text.trim()) throw new Error("empty provider response");
  return text;
}

async function callProvider(provider, messages) {
  if (provider === "groq") {
    if (!process.env.GROQ_API_KEY) throw new Error("provider not configured");
    return callOpenAICompatible({
      baseUrl: "https://api.groq.com/openai/v1",
      apiKey: process.env.GROQ_API_KEY,
      model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
      messages
    });
  }
  if (provider === "openai") {
    if (!process.env.OPENAI_API_KEY) throw new Error("provider not configured");
    return callOpenAICompatible({
      baseUrl: "https://api.openai.com/v1",
      apiKey: process.env.OPENAI_API_KEY,
      model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
      messages
    });
  }
  if (provider === "selfhosted") {
    if (!process.env.SELF_HOSTED_BASE_URL) throw new Error("provider not configured");
    return callOpenAICompatible({
      baseUrl: process.env.SELF_HOSTED_BASE_URL,
      apiKey: process.env.SELF_HOSTED_API_KEY || "",
      model: process.env.SELF_HOSTED_MODEL || "local-model",
      messages
    });
  }
  if (provider === "gemini") return callGemini(messages);
  throw new Error("unknown provider");
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return json(res, 405, { error: "METHOD_NOT_ALLOWED" });
  }

  const expected = process.env.MARCO_API_KEY;
  const supplied = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!expected || !supplied || supplied.length !== expected.length ||
      !cryptoSafeEqual(supplied, expected)) {
    return json(res, 401, { error: "UNAUTHORIZED" });
  }

  let messages;
  try {
    messages = getMessages(req.body?.messages);
  } catch (e) {
    return json(res, 400, { error: "INVALID_REQUEST", message: e.message });
  }

  const attempts = [];
  for (const provider of getProviders()) {
    try {
      const text = await callProvider(provider, messages);
      return json(res, 200, {
        ok: true,
        provider,
        model: provider === "groq" ? (process.env.GROQ_MODEL || "llama-3.3-70b-versatile")
          : provider === "openai" ? (process.env.OPENAI_MODEL || "gpt-4.1-mini")
          : provider === "gemini" ? (process.env.GEMINI_MODEL || "gemini-2.5-flash")
          : (process.env.SELF_HOSTED_MODEL || "local-model"),
        text,
        fallbackUsed: attempts.length > 0
      });
    } catch (e) {
      attempts.push({ provider, status: Number.isInteger(e.status) ? e.status : null });
    }
  }

  return json(res, 503, {
    ok: false,
    error: "NO_AI_PROVIDER_AVAILABLE",
    message: "All configured AI providers failed or are not configured.",
    attempts
  });
}

function cryptoSafeEqual(a, b) {
  // Constant-time comparison without exposing key contents.
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
