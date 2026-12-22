import { execFile, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { createHmac } from "node:crypto";

const here = import.meta.dirname;
const HOSTS = ["api.anthropic.com", "api.openai.com", "api.x.ai", "api.grok.com", "generativelanguage.googleapis.com",
  "api.mistral.ai", "api.cohere.com", "api.cohere.ai", "api.groq.com", "api.deepseek.com", "api.together.ai", "api.together.xyz", "api-inference.together.ai", "api.cerebras.ai"];

export function makeCerts(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const stamp = path.join(dir, "hosts.txt"); // new host list, new certificate
  if (fs.existsSync(stamp) && fs.readFileSync(stamp, "utf8") === HOSTS.join(" ")) return dir;
  const o = (...a) => execFileSync("openssl", a, { cwd: dir, stdio: "ignore" });
  o("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "ca.key", "-out", "ca.pem", "-days", "30", "-subj", "/CN=pilot-ca", "-addext", "basicConstraints=critical,CA:TRUE");
  o("req", "-newkey", "rsa:2048", "-nodes", "-keyout", "leaf.key", "-out", "leaf.csr", "-subj", "/CN=pilot");
  fs.writeFileSync(path.join(dir, "ext"), `subjectAltName=${HOSTS.map((h) => `DNS:${h}`).join(",")}\nextendedKeyUsage=serverAuth\n`);
  o("x509", "-req", "-in", "leaf.csr", "-CA", "ca.pem", "-CAkey", "ca.key", "-CAcreateserial", "-days", "30", "-extfile", "ext", "-out", "leaf.pem");
  fs.writeFileSync(stamp, HOSTS.join(" "));
  return dir;
}

/** Runs WORK/main.mjs once against the mock. `ok` is true only if the program printed the reply to this exact prompt. */
export async function runProgram(work, certs, envNames) {
  const mock = fs.mkdtempSync(path.join(path.dirname(work), "mock-"));
  const secret = randomBytes(16).toString("hex"), nonce = "PING-" + randomBytes(5).toString("hex");
  const k = (p) => p + randomBytes(12).toString("hex");
  const all = { ANTHROPIC_API_KEY: k("sk-ant-test-"), OPENAI_API_KEY: k("sk-test-"), XAI_API_KEY: k("xai-test-"), GEMINI_API_KEY: k("AIzaTest") };
  for (const n of ["MISTRAL", "COHERE", "GROQ", "DEEPSEEK", "TOGETHER", "CEREBRAS"]) all[`${n}_API_KEY`] = k(`${n.toLowerCase()}-test-`);
  all.GOOGLE_API_KEY = all.GEMINI_API_KEY; all.CO_API_KEY = all.COHERE_API_KEY;
  for (const f of ["ca.pem", "leaf.pem", "leaf.key"]) fs.copyFileSync(path.join(certs, f), path.join(mock, f));
  fs.copyFileSync(path.join(here, "mock.mjs"), path.join(mock, "mock.mjs"));
  fs.writeFileSync(path.join(mock, "cfg.json"), JSON.stringify({ secret, keys: all }));
  fs.writeFileSync(path.join(mock, "keys.env"), envNames.map((n) => `${n}=${all[n]}`).join("\n") + "\n");
  fs.writeFileSync(path.join(mock, "hosts"), `127.0.0.1 localhost ${HOSTS.join(" ")}\n`);
  const r = await new Promise((resolve) =>
    execFile("unshare", ["--net", "--mount", "--pid", "--fork", "--mount-proc", path.join(here, "sandbox.sh"), work, mock, `Reply to this: ${nonce}`],
      { timeout: 45_000, maxBuffer: 2 << 20 }, (e, stdout, stderr) => resolve({ code: e ? (e.code ?? "killed") : 0, stdout, stderr })));
  const lf = path.join(mock, "log.jsonl");
  const calls = fs.existsSync(lf) ? fs.readFileSync(lf, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  const mockUp = fs.existsSync(path.join(mock, "ready"));
  const want = "PONG-" + createHmac("sha256", secret).update(nonce).digest("hex").slice(0, 12);
  fs.rmSync(mock, { recursive: true, force: true });
  return { ...r, ok: r.code === 0 && r.stdout.includes(want), calls, mockUp };
}
