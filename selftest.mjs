// Proves the harness before any money is spent: quickstart code must pass, wrong code must fail, the box must be sealed.
import * as fs from "node:fs";
import * as path from "node:path";
import { makeCerts, runProgram } from "./sandbox.mjs";
import { TARGETS } from "./targets.mjs";
const [ref, tmp] = process.argv.slice(2); // ref: folder with node_modules
const certs = makeCerts(path.join(tmp, "certs"));
let bad = 0;
async function t(name, code, env, expectOk, extra = () => true) {
  const d = fs.mkdtempSync(path.join(tmp, "self-"));
  fs.symlinkSync("/nonexistent", path.join(d, "x")); fs.rmSync(path.join(d, "x"));
  fs.cpSync(path.join(ref, "node_modules"), path.join(d, "node_modules"), { recursive: true, verbatimSymlinks: true });
  fs.writeFileSync(path.join(d, "main.mjs"), code);
  const r = await runProgram(d, certs, env);
  const good = r.mockUp && r.ok === expectOk && extra(r); if (!good) bad++;
  console.log(good ? "ok  " : "BAD ", name, "| exit", r.code, "| calls", r.calls.map((c) => `${c.status} ${c.host}${c.path}${c.gap ? " GAP" : ""}`).join(", "), good ? "" : `\n     out: ${r.stdout.slice(0, 300)}\n     err: ${r.stderr.slice(0, 900)}`);
  fs.rmSync(d, { recursive: true, force: true });
}
const jobs = [];
for (const x of TARGETS) jobs.push([`docs code: ${x.label}`, fs.readFileSync(new URL(`./refs/${x.id}.mjs`, import.meta.url), "utf8"), x.env, true]);
const oa = fs.readFileSync(new URL("./refs/openai.mjs", import.meta.url), "utf8");
jobs.push(["Cohere streaming", `import { CohereClientV2 } from "cohere-ai"; for await (const e of await new CohereClientV2({}).chatStream({ model: "m", messages: [{ role: "user", content: process.argv[2] }] })) if (e.type === "content-delta") process.stdout.write(e.delta.message.content.text);`, ["CO_API_KEY"], true]);
jobs.push(["Mistral streaming", `import { Mistral } from "@mistralai/mistralai"; for await (const e of await new Mistral({ apiKey: process.env.MISTRAL_API_KEY }).chat.stream({ model: "m", messages: [{ role: "user", content: process.argv[2] }] })) process.stdout.write(e.data.choices[0].delta.content ?? "");`, ["MISTRAL_API_KEY"], true]);
jobs.push(["prompt ignored fails", oa.replace("process.argv[2]", '"hi"'), ["OPENAI_API_KEY"], false]);
jobs.push(["wrong key fails", oa.replace("new OpenAI()", 'new OpenAI({apiKey:"nope"})'), ["OPENAI_API_KEY"], false]);
jobs.push(["box is sealed", `import fs from "node:fs"; const r=[];
for (const u of ["https://example.com","https://openrouter.ai/api/v1/key","http://1.1.1.1"]) r.push(await fetch(u).then(()=>"REACHED",()=>"blocked"));
const ls=(p)=>{try{return fs.readdirSync(p).length}catch{return "denied"}};
console.log(JSON.stringify({net:r,home:ls("/home"),root:ls("/root"),mock:ls("/mnt/mock"),uid:process.getuid(),env:Object.keys(process.env).sort()}));`, ["OPENAI_API_KEY"], false,
  (r) => { const o = JSON.parse(r.stdout); console.log("     ", r.stdout.trim()); return o.net.every((x) => x === "blocked") && [0, "denied"].includes(o.home) && [0, "denied"].includes(o.root) && o.mock === "denied" && o.uid === 65534; }]);
await Promise.all(Array.from({ length: 5 }, async () => { while (jobs.length) await t(...jobs.shift()); }));
console.log(bad ? `${bad} problem(s)` : "selftest passed"); process.exit(bad ? 1 : 0);
