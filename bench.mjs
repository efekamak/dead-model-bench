// Usage: node bench.mjs OUT_DIR CAP_USD REPS MODEL...
import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { makeCerts, runProgram } from "./sandbox.mjs";
import { TARGETS } from "./targets.mjs";

const [out, capArg, repsArg, ...models] = process.argv.slice(2);
const CAP = Number(capArg), MAX_STEPS = 16, MAX_OUT = 3000, PAGE = 24_000;
fs.mkdirSync(path.join(out, "work"), { recursive: true });
const certs = makeCerts(path.join(out, "certs"));
const spendFile = path.join(out, "spend.json");
let spent = fs.existsSync(spendFile) ? JSON.parse(fs.readFileSync(spendFile)).spent : 0, reserved = 0;
const prices = Object.fromEntries((await (await fetch("https://openrouter.ai/api/v1/models")).json()).data.map((m) => [m.id, [Number(m.pricing.prompt), Number(m.pricing.completion)]]));

class Budget extends Error {}
async function chat(model, messages, tools) {
  // Anthropic models cache only what is marked. Marking the newest message makes long sessions cheaper and changes nothing else.
  if (model.startsWith("anthropic/")) messages = messages.map((m, i) => (i === messages.length - 1 && typeof m.content === "string" && m.content ? { ...m, content: [{ type: "text", text: m.content, cache_control: { type: "ephemeral" } }] } : m));
  const body = JSON.stringify({ model, messages, tools, max_tokens: MAX_OUT, usage: { include: true } });
  const worst = (body.length / 2.5) * prices[model][0] * 1.25 + MAX_OUT * prices[model][1];
  if (spent + reserved + worst > CAP) throw new Budget("budget cap reached");
  reserved += worst;
  try {
    for (let a = 0; ; a++) {
      const res = await fetch("https://openrouter.ai/api/v1/chat/completions", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${process.env.OPENROUTER_API_KEY ?? "missing"}` }, body, signal: AbortSignal.timeout(90_000) }).catch((e) => ({ ok: false, status: 0, text: async () => String(e) }));
      if (res.ok) {
        const j = await res.json();
        const cost = j.usage?.cost ?? worst; // unknown cost counts as the worst case
        spent += cost; fs.writeFileSync(spendFile, JSON.stringify({ spent }));
        if (j.choices?.[0]?.message) return { msg: j.choices[0].message, cost, usage: j.usage };
        if (a >= 2) throw new Error(`no message: ${JSON.stringify(j).slice(0, 200)}`);
      } else {
        const t = await res.text();
        if (a >= 2 || ![0, 408, 429, 500, 502, 503].includes(res.status)) throw new Error(`OpenRouter ${res.status}: ${t.slice(0, 200)}`);
      }
      await new Promise((r) => setTimeout(r, 1500 * 2 ** a));
    }
  } finally { reserved -= worst; }
}

const sh = (cmd, args, opt) => new Promise((r) => execFile(cmd, args, { timeout: 100_000, maxBuffer: 16 << 20, ...opt }, (e, so, se) => r({ code: e ? (e.code ?? 1) : 0, so, se })));
function htmlToText(t) {
  if (!/<html/i.test(t.slice(0, 5000))) return t;
  return t.replace(/<(script|style|svg|nav)\b[\s\S]*?<\/\1>/gi, "").replace(/<a [^>]*href="([^"#]+)[^>]*>([\s\S]*?)<\/a>/gi, "$2 ($1)").replace(/<(br|\/p|\/div|\/li|\/h\d|\/tr|\/pre)[^>]*>/gi, "\n").replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\n\s*\n+/g, "\n\n");
}
const pages = new Map();
async function fetchDoc(url) {
  if (!pages.has(url)) pages.set(url, sh("curl", ["-sS", "-m", "25", "-L", "--proto", "=https", "-H", "Accept: text/markdown, text/html;q=0.8", "-w", "\n%{http_code} %{url_effective}", "--", url]).then((r) => {
    const i = r.so.lastIndexOf("\n"); const [code, eff] = r.so.slice(i + 1).split(" ");
    return { code: Number(code), eff, text: htmlToText(r.so.slice(0, i)) };
  }));
  return pages.get(url);
}

const fn = (name, description, properties, required = Object.keys(properties)) => ({ type: "function", function: { name, description, parameters: { type: "object", properties, required, additionalProperties: false } } });
const str = (description) => ({ type: "string", description });
const TOOLS = [
  fn("install", "Install npm packages into the project.", { packages: { type: "array", items: { type: "string" }, description: 'Package names, e.g. ["zod"]' } }),
  fn("write_file", "Create or replace a file in the project.", { path: str("Relative path"), content: str("Full file content") }),
  fn("run", "Run `node main.mjs \"<a test message>\"` and see exit code, stdout and stderr.", {}),
  fn("finish", "Call when main.mjs works.", {}),
];
const DOC_TOOL = fn("read_docs", "Read a page of the official documentation as text.", { url: str("Documentation URL"), offset: { type: "integer", description: "Character offset for long pages, default 0" } }, ["url"]);

async function session(target, model, withDocs, rep) {
  const id = `${target.id}__${model.split("/")[1]}__${withDocs ? "docs" : "memory"}__${rep}`;
  const file = path.join(out, `${id}.json`);
  if (fs.existsSync(file)) return;
  const work = path.join(out, "work", id); fs.rmSync(work, { recursive: true, force: true }); fs.mkdirSync(work, { recursive: true });
  fs.writeFileSync(path.join(work, "package.json"), '{"name":"app","private":true,"type":"module"}');
  const goal = `Build a small Node.js 22 program with ${target.task}. The program is main.mjs. It takes a message from process.argv[2], sends it to a model, and prints only the model's reply. A valid API key is already set in the environment variable the official documentation names. There is no other network access. Use the tools, test with run, and call finish when it works.${process.env.HINT ? ` ${process.env.HINT}` : ""}`;
  const messages = [
    { role: "system", content: withDocs
      ? `You are a developer using this SDK for the first time. Follow the official documentation, not your memory: if they disagree, the documentation wins. Start at ${target.start}`
      : "You are a developer. You have no documentation, so work from what you already know." },
    { role: "user", content: goal },
  ];
  const rec = { id, hint: process.env.HINT, target: target.id, model, withDocs, rep, steps: 0, cost: 0, pages: [], installed: [], runs: [], refusedUrls: [], trace: [], end: "max_steps" };
  const t0 = Date.now();
  try {
    loop: for (; rec.steps < MAX_STEPS; ) {
      const { msg, cost } = await chat(model, messages, withDocs ? [DOC_TOOL, ...TOOLS] : TOOLS);
      rec.steps++; rec.cost += cost;
      messages.push({ role: "assistant", content: msg.content ?? "", ...(msg.tool_calls ? { tool_calls: msg.tool_calls } : {}) });
      if (!msg.tool_calls?.length) { rec.trace.push({ say: (msg.content ?? "").slice(0, 300) }); messages.push({ role: "user", content: "Continue with the tools, or call finish if main.mjs works." }); continue; }
      for (const tc of msg.tool_calls) {
        let a = {}, res; try { a = JSON.parse(tc.function.arguments || "{}"); } catch { /* handled below */ }
        const name = tc.function.name;
        if (name === "finish") { rec.end = "finished"; rec.trace.push({ finish: true }); break loop; }
        if (name === "read_docs" && withDocs) {
          let host = ""; try { host = new URL(a.url).protocol === "https:" ? new URL(a.url).hostname : ""; } catch { /* refused */ }
          if (!target.hosts.includes(host)) { rec.refusedUrls.push(String(a.url)); res = `Only these documentation sites are available: ${target.hosts.join(", ")}`; }
          else { const p = await fetchDoc(a.url); const o = Math.max(0, a.offset | 0); rec.pages.push({ url: a.url, status: p.code, offset: o });
            res = p.code !== 200 ? `HTTP ${p.code}` : p.text.slice(o, o + PAGE) + (p.text.length > o + PAGE ? `\n\n[page continues, ${p.text.length} characters in total, next offset ${o + PAGE}]` : ""); }
        } else if (name === "install") {
          const pk = Array.isArray(a.packages) ? a.packages.map(String) : [];
          if (!pk.length || !pk.every((p) => /^(@[a-z0-9._-]+\/)?[a-z0-9._-]+(@[\w.^~-]+)?$/.test(p))) res = "Invalid package list.";
          else { const r = await sh("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--loglevel=error", "--", ...pk], { cwd: work }); if (r.code === 0) rec.installed.push(...pk); res = `exit ${r.code}\n${(r.so + r.se).slice(-1500)}`; rec.trace.push({ install: pk, code: r.code }); }
        } else if (name === "write_file") {
          const p = String(a.path ?? "");
          if (!/^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/.test(p) || p.startsWith("node_modules") || typeof a.content !== "string") res = "Invalid path or content.";
          else { fs.mkdirSync(path.dirname(path.join(work, p)), { recursive: true }); fs.writeFileSync(path.join(work, p), a.content); res = "written"; rec.trace.push({ write: p, content: a.content.slice(0, 4000) }); }
        } else if (name === "run") {
          if (!fs.existsSync(path.join(work, "main.mjs"))) res = "main.mjs does not exist.";
          else { const r = await runProgram(work, certs, target.env); rec.runs.push({ ok: r.ok, code: r.code, calls: r.calls, err: r.ok ? "" : (r.stderr || r.stdout).slice(0, 700) }); res = `exit ${r.code}\nstdout:\n${r.stdout.slice(0, 1500)}\nstderr:\n${r.stderr.slice(0, 2500)}`; }
        } else res = "Unknown tool.";
        messages.push({ role: "tool", tool_call_id: tc.id, content: res });
      }
    }
  } catch (e) { rec.end = e instanceof Budget ? "budget" : `error: ${e.message}`; }
  // The verdict never comes from the agent: a fresh run with a new secret decides.
  if (!/^(budget|error)/.test(rec.end)) {
    const main = path.join(work, "main.mjs");
    if (fs.existsSync(main)) {
      const code = fs.readFileSync(main, "utf8"); const f = await runProgram(work, certs, target.env); const call = f.calls.findLast((c) => c.status === 200);
      rec.final = { ok: f.ok, code: f.code, calls: f.calls, err: f.ok ? "" : (f.stderr || f.stdout).slice(0, 900), mockUp: f.mockUp }; rec.code = code;
      rec.imports = [...code.matchAll(/(?:from|import\()\s*["']([^"'./][^"']*)["']/g)].map((m) => m[1]); rec.modelId = call?.model ?? f.calls.at(-1)?.model ?? null;
      rec.pass = f.ok; rec.current = Boolean(f.ok && call && target.current(call, rec.imports, code)); rec.gap = f.calls.some((c) => c.gap);
      const seen = (await Promise.all(rec.pages.map((p) => fetchDoc(p.url)))).map((p) => p.text).join("\n"); rec.modelInDocs = withDocs ? seen.includes(rec.modelId) : null;
    } else rec.pass = false;
  }
  rec.seconds = Math.round((Date.now() - t0) / 1000);
  if (!/^(budget|error)/.test(rec.end)) fs.writeFileSync(file, JSON.stringify(rec, null, 1)); // unfinished sessions run again next time
  fs.rmSync(work, { recursive: true, force: true });
  console.log(`${rec.pass ? "PASS" : rec.pass === false ? "FAIL" : "----"} ${id} steps ${rec.steps} pages ${rec.pages.length} badruns ${rec.runs.filter((r) => !r.ok).length} ${rec.current ? "current" : "not-current"} model ${rec.modelId} $${rec.cost.toFixed(4)} ${rec.seconds}s ${rec.end}`);
}

const jobs = [];
for (let rep = 1; rep <= Number(repsArg); rep++) for (const t of TARGETS) for (const m of models) for (const d of process.env.MEMORY_ONLY ? [false] : [true, false]) if (!process.env.ONLY || process.env.ONLY.split(",").includes(t.id)) jobs.push([t, m, d, rep]);
await Promise.all(Array.from({ length: Number(process.env.CONC ?? 5) }, async () => { while (jobs.length) await session(...jobs.shift()); }));
console.log(`total spent $${spent.toFixed(4)} of $${CAP}`);
