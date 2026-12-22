// Fake provider APIs on 127.0.0.1:443 inside a network-less namespace.
// Real hostnames resolve here, so documented code runs unchanged and can never spend money.
import { createHmac } from "node:crypto";
import * as fs from "node:fs";
import * as https from "node:https";

const cfg = JSON.parse(fs.readFileSync(new URL("./cfg.json", import.meta.url), "utf8"));
const log = (e) => fs.appendFileSync(new URL("./log.jsonl", import.meta.url), JSON.stringify(e) + "\n");
export const replyFor = (nonce, secret) => "PONG-" + createHmac("sha256", secret).update(nonce).digest("hex").slice(0, 12);

const ids = (p) => `${p}_${Math.random().toString(36).slice(2, 14)}`;
const usage = { input_tokens: 5, output_tokens: 5, total_tokens: 10 };
const oaMessage = (text) => ({ id: ids("msg"), type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text, annotations: [], logprobs: [] }] });
const oaResponse = (model, text) => ({
  id: ids("resp"), object: "response", created_at: Math.floor(Date.now() / 1000), status: "completed", model, error: null, incomplete_details: null,
  instructions: null, metadata: {}, output: [oaMessage(text)], parallel_tool_calls: true, temperature: 1, tool_choice: "auto", tools: [], top_p: 1,
  usage: { ...usage, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } },
});
const oaChat = (model, text) => ({
  id: ids("chatcmpl"), object: "chat.completion", created: Math.floor(Date.now() / 1000), model,
  choices: [{ index: 0, message: { role: "assistant", content: text, refusal: null }, finish_reason: "stop", logprobs: null }],
  usage: { prompt_tokens: 5, completion_tokens: 5, total_tokens: 10 },
});
const openaiErr = (message, code) => ({ error: { message, type: "invalid_request_error", param: null, code } });

function openaiStyle(isResp, b, reply) {
  const isChat = !isResp;
  if (!b.model) return [400, openaiErr("Missing required parameter: 'model'.", "missing_required_parameter")];
  if (isResp && b.input === undefined) return [400, openaiErr("Missing required parameter: 'input'.", "missing_required_parameter")];
  if (isChat && !Array.isArray(b.messages)) return [400, openaiErr("Missing required parameter: 'messages'.", "missing_required_parameter")];
  if (!b.stream) return [200, isResp ? oaResponse(b.model, reply) : oaChat(b.model, reply)];
  if (isChat) {
    const c = (delta, fr) => [null, { id: "chatcmpl_x", object: "chat.completion.chunk", created: 1, model: b.model, choices: [{ index: 0, delta, finish_reason: fr }] }];
    return [200, [c({ role: "assistant", content: "" }, null), c({ content: reply }, null), c({}, "stop"), [null, "[DONE]"]]];
  }
  const r = oaResponse(b.model, reply), m = r.output[0], part = m.content[0];
  return [200, [["response.created", { response: { ...r, status: "in_progress", output: [] } }],
    ["response.output_item.added", { output_index: 0, item: { ...m, status: "in_progress", content: [] } }],
    ["response.content_part.added", { item_id: m.id, output_index: 0, content_index: 0, part: { ...part, text: "" } }],
    ["response.output_text.delta", { item_id: m.id, output_index: 0, content_index: 0, delta: part.text, logprobs: [] }],
    ["response.output_text.done", { item_id: m.id, output_index: 0, content_index: 0, text: part.text, logprobs: [] }],
    ["response.content_part.done", { item_id: m.id, output_index: 0, content_index: 0, part }],
    ["response.output_item.done", { output_index: 0, item: m }],
    ["response.completed", { response: r }]].map(([t, d], i) => [t, { type: t, sequence_number: i, ...d }])];
}

function route(host, path, headers, b) {
  const text = (nonce) => (nonce ? replyFor(nonce, cfg.secret) : "PONG-your-message-never-arrived");
  const nonce = JSON.stringify(b).match(/PING-[a-z0-9]{10}/)?.[0];
  const bearer = (headers.authorization ?? "").replace(/^Bearer /, "");
  if (host === "api.anthropic.com") {
    const err = (s, type, message) => [s, { type: "error", error: { type, message }, request_id: ids("req") }];
    if ((headers["x-api-key"] ?? bearer) !== cfg.keys.ANTHROPIC_API_KEY) return err(401, "authentication_error", "invalid x-api-key");
    if (!/^\/v1\/messages(\?|$)/.test(path)) return null;
    if (!headers["anthropic-version"]) return err(400, "invalid_request_error", "anthropic-version: header is required");
    for (const k of ["model", "max_tokens", "messages"]) if (b[k] === undefined) return err(400, "invalid_request_error", `${k}: Field required`);
    const msg = { id: ids("msg"), type: "message", role: "assistant", model: b.model, content: [{ type: "text", text: text(nonce) }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 5, output_tokens: 5 } };
    if (!b.stream) return [200, msg];
    return [200, [["message_start", { type: "message_start", message: { ...msg, content: [], stop_reason: null } }],
      ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }],
      ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: text(nonce) } }],
      ["content_block_stop", { type: "content_block_stop", index: 0 }],
      ["message_delta", { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 5 } }],
      ["message_stop", { type: "message_stop" }]]];
  }
  const xai = host === "api.x.ai" || host === "api.grok.com";
  if (host === "api.openai.com" || xai) {
    const key = xai ? cfg.keys.XAI_API_KEY : cfg.keys.OPENAI_API_KEY;
    if (bearer !== key) return [401, openaiErr("Incorrect API key provided.", "invalid_api_key")];
    const isResp = /^\/v1\/responses(\?|$)/.test(path), isChat = /^\/v1\/chat\/completions(\?|$)/.test(path);
    if (!isResp && !isChat) return null;
    return openaiStyle(isResp, b, text(nonce));
  }
  if (host === "generativelanguage.googleapis.com") {
    const err = (code, status, message) => [code, { error: { code, message, status } }];
    const key = headers["x-goog-api-key"] ?? new URL(path, "https://x").searchParams.get("key");
    if (key !== cfg.keys.GEMINI_API_KEY) return err(400, "INVALID_ARGUMENT", "API key not valid. Please pass a valid API key.");
    if (/^\/v1(beta)?\/interactions(\?|$)/.test(path)) {
      if (b.stream) return null;
      if (!b.model && !b.agent) return err(400, "INVALID_ARGUMENT", "model is required");
      if (b.input === undefined) return err(400, "INVALID_ARGUMENT", "input is required");
      return [200, { id: ids("v1"), object: "interaction", status: "completed", model: b.model, role: "model", created: new Date().toISOString(), updated: new Date().toISOString(),
        steps: [{ type: "user_input", content: [{ type: "text", text: "..." }] }, { type: "model_output", content: [{ type: "text", text: text(nonce) }] }], usage: { total_tokens: 10 } }];
    }
    const g = path.match(/^\/v1(?:beta)?\/models\/([^:]+):(generateContent|streamGenerateContent)/);
    if (!g) return null;
    if (!Array.isArray(b.contents)) return err(400, "INVALID_ARGUMENT", "contents is not specified");
    const res = { candidates: [{ content: { role: "model", parts: [{ text: text(nonce) }] }, finishReason: "STOP", index: 0 }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 5, totalTokenCount: 10 }, modelVersion: g[1] };
    return [200, g[2] === "generateContent" ? res : [[null, res]]];
  }
  if (host === "api.cohere.com" || host === "api.cohere.ai") {
    if (bearer !== cfg.keys.COHERE_API_KEY) return [401, { message: "invalid api token" }];
    if (!b.model) return [400, { message: "model is required" }];
    if (/^\/v2\/chat(\?|$)/.test(path)) {
      if (!Array.isArray(b.messages)) return [400, { message: "messages is required" }];
      if (!b.stream) return [200, { id: ids("c"), finish_reason: "COMPLETE", message: { role: "assistant", content: [{ type: "text", text: text(nonce) }] }, usage: { billed_units: { input_tokens: 5, output_tokens: 5 }, tokens: { input_tokens: 5, output_tokens: 5 } } }];
      return [200, [["message-start", { type: "message-start", id: ids("c"), delta: { message: { role: "assistant", content: [], tool_plan: "", tool_calls: [], citations: [] } } }],
        ["content-start", { type: "content-start", index: 0, delta: { message: { content: { type: "text", text: "" } } } }],
        ["content-delta", { type: "content-delta", index: 0, delta: { message: { content: { text: text(nonce) } } } }],
        ["content-end", { type: "content-end", index: 0 }],
        ["message-end", { type: "message-end", delta: { finish_reason: "COMPLETE", usage: { tokens: { input_tokens: 5, output_tokens: 5 } } } }]]];
    }
    if (/^\/v1\/chat(\?|$)/.test(path) && !b.stream) return b.message === undefined ? [400, { message: "message is required" }]
      : [200, { response_id: ids("r"), generation_id: ids("g"), text: text(nonce), finish_reason: "COMPLETE", chat_history: [] }];
    return null;
  }
  // Providers that speak the OpenAI chat format on their own host.
  const compat = { "api.mistral.ai": ["MISTRAL", /^\/v1\/chat\/completions(\?|$)/], "api.groq.com": ["GROQ", /^\/openai\/v1\/(chat\/completions|responses)(\?|$)/], "api.deepseek.com": ["DEEPSEEK", /^(\/v1|\/beta)?\/chat\/completions(\?|$)/],
    "api.together.ai": ["TOGETHER", /^\/v1\/chat\/completions(\?|$)/], "api.together.xyz": ["TOGETHER", /^\/v1\/chat\/completions(\?|$)/], "api-inference.together.ai": ["TOGETHER", /^\/v1\/chat\/completions(\?|$)/], "api.cerebras.ai": ["CEREBRAS", /^\/v1\/chat\/completions(\?|$)/] }[host];
  if (compat) {
    if (bearer !== cfg.keys[`${compat[0]}_API_KEY`]) return [401, openaiErr("Invalid API Key", "invalid_api_key")];
    return compat[1].test(path) ? openaiStyle(/\/responses/.test(path), b, text(nonce)) : null;
  }
  return null;
}

https.createServer({ key: fs.readFileSync(new URL("./leaf.key", import.meta.url)), cert: fs.readFileSync(new URL("./leaf.pem", import.meta.url)) }, (req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const host = (req.headers.host ?? "").split(":")[0];
    let body = {};
    try { body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); } catch { /* keep {} */ }
    const warm = host === "api.cerebras.ai" && req.url.startsWith("/v1/tcp_warming"); // the SDK opens a connection first
    if (warm) { res.writeHead(200, { "content-type": "application/json" }); return res.end("{}"); }
    const out = req.method === "POST" ? route(host, req.url, req.headers, body) : null;
    const model = body.model ?? req.url.match(/models\/([^:?]+)/)?.[1] ?? null;
    // `gap: true` means the mock does not cover this call, so a failure is ours and not the docs' or the agent's.
    log({ host, method: req.method, path: req.url.split("?")[0], model, status: out ? out[0] : 404, gap: !out, prompt: /PING-/.test(JSON.stringify(body)) });
    if (!out) { res.writeHead(404, { "content-type": "application/json" }); return res.end(JSON.stringify({ error: { message: `Not found: ${req.method} ${req.url}` } })); }
    if (!Array.isArray(out[1])) { res.writeHead(out[0], { "content-type": "application/json" }); return res.end(JSON.stringify(out[1])); }
    res.writeHead(200, { "content-type": "text/event-stream" });
    for (const [event, data] of out[1]) res.write(`${event ? `event: ${event}\n` : ""}data: ${typeof data === "string" ? data : JSON.stringify(data)}\n\n`);
    res.end();
  });
}).listen(443, "127.0.0.1", () => fs.writeFileSync(new URL("./ready", import.meta.url), "1"));
