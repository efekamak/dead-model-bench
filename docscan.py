"""Which providers' own docs still show a shut-down model in a code example?  Usage: python3 -I docscan.py OUT_DIR
Reads each provider's deprecations page for ids whose date has passed, then the code blocks of the guide pages listed in llms.txt."""
import concurrent.futures as cf, datetime as dt, html, json, os, re, subprocess, sys
OUT = sys.argv[1]; TODAY = dt.date(2026, 12, 22); CAP = 600
def get(u, md=True):
    r = subprocess.run(["curl", "-sS", "-m", "20", "-L", "--proto", "=https", *(["-H", "Accept: text/markdown, text/html;q=0.8"] if md else []), "-w", "\n%{http_code}", "--", u], capture_output=True, text=True, errors="replace").stdout
    b, c = r.rsplit("\n", 1) if "\n" in r else ("", "0"); return (b if c == "200" else "")
MON = {m: i + 1 for i, m in enumerate("jan feb mar apr may jun jul aug sep oct nov dec".split())}
def date(s):
    if m := re.search(r"(\d{4})-(\d\d)-(\d\d)", s): return dt.date(*map(int, m.groups()))
    if m := re.search(r"\b(\d\d?)/(\d\d?)/(\d\d)\b", s): return dt.date(2000 + int(m[3]), int(m[1]), int(m[2]))
    if m := re.search(r"([A-Z][a-z]{2})[a-z]*\.? (\d\d?), (\d{4})", s): return dt.date(int(m[3]), MON[m[1].lower()], int(m[2]))
rows = lambda t: [[c.strip() for c in l.strip().strip("|").split("|")] for l in t.split("\n") if l.lstrip().startswith("|")]
ticks = lambda s: re.findall(r"`([\w./:-]+)`", s)
def dead_anthropic(t): return {r[0].strip("`") for r in rows(t) if len(r) > 2 and r[1] == "Retired"} | {"claude-sonnet-4-5"}
def dead_openai(t): return {i for r in rows(t) if (d := date(r[0])) and d <= TODAY for i in ticks(r[1])}
def dead_gemini(t):
    out = set()
    for b in re.split(r"<tr>|\n(?=\|)", t):
        ds = [d for d in (date(x) for x in re.findall(r"[A-Z][a-z]+ \d\d?, \d{4}", b)) if d]; i = ticks(b)
        if i and len(ds) >= 2 and ds[1] <= TODAY: out.add(i[0])
    return out
def dead_groq(t): return {re.sub(r"[`\\]", "", r[0]) for r in rows(t) if len(r) > 2 and (d := date(r[1])) and d <= TODAY}
def dead_cohere(t): return {i for i in ticks("\n".join(l for l in t.split("\n") if re.match(r"\s*\* `", l)).split("Chat tasks")[0]) if not re.search(r"v3|v4|command-a|r7b|08-2024", i)} | {"command-r", "command-r-plus", "command", "command-light"}
def dead_together(t): return {ticks(r[1])[0] for r in rows(t.split("### Inference")[1].split("### Fine-tuning")[0]) if len(r) > 2 and (d := date(r[0])) and d <= TODAY and ticks(r[1])}
def dead_cerebras(t): return {i for l in t.split("\n") if l.startswith("**Deprecated `") for i in ticks(l)} | {"llama3.1-70b"}
def dead_deepseek(t): return {"deepseek-chat", "deepseek-reasoner"}
def dead_mistral(t):
    t = html.unescape(re.sub(r"<[^>]+>", "\n", re.sub(r"<(script|style)\b.*?</\1>", "", t, flags=re.S))); t = t[t.find("Deprecated & retired models"):]; out, ids, ds = set(), [], []
    for l in filter(None, map(str.strip, t.split("\n"))):
        if re.fullmatch(r"[a-z][a-z0-9]*(-[a-z0-9]+)+", l): ids = ids + [l] if not ds else [l]; ds = []
        elif (d := date(l)) and len(l) < 16:
            ds.append(d)
            if len(ds) == 2 and ds[1] <= TODAY: out |= {i for i in ids if not i.endswith("latest")}
            if len(ds) == 2: ids = []
    return out
P = {
    "Anthropic": ("https://platform.claude.com/docs/en/about-claude/model-deprecations", dead_anthropic, "https://platform.claude.com/llms.txt", r"https://platform\.claude\.com/docs/en/[\w./-]+"),
    "OpenAI": ("https://developers.openai.com/api/docs/deprecations", dead_openai, "https://developers.openai.com/api/docs/llms.txt", r"https://developers\.openai\.com/api/docs/[\w./-]+"),
    "Gemini": ("https://aistudio.google.com/docs/deprecations", dead_gemini, "https://aistudio.google.com/llms.txt", r"https://(?:ai\.google\.dev/gemini-api|aistudio\.google\.com)/docs/[\w./-]+"),
    "Mistral": ("https://docs.mistral.ai/models", dead_mistral, "https://docs.mistral.ai/llms.txt", r"(?<=\()/llms/[\w./-]+"),
    "Cohere": ("https://docs.cohere.com/docs/deprecations", dead_cohere, "https://docs.cohere.com/v2/llms.txt", r"https://docs\.cohere\.com/v2/docs/[\w./-]+"),
    "Groq": ("https://console.groq.com/docs/deprecations.md", dead_groq, "https://console.groq.com/llms.txt", r"https://console\.groq\.com/docs/[\w./-]+"),
    "DeepSeek": ("https://api-docs.deepseek.com/updates", dead_deepseek, "https://api-docs.deepseek.com/sitemap.xml", r"https://api-docs\.deepseek\.com/(?!zh-cn|news)[\w./-]*"),
    "Together AI": ("https://docs.together.ai/docs/deprecations", dead_together, "https://docs.together.ai/llms.txt", r"https://docs\.together\.ai/docs/[\w./-]+"),
    "Cerebras": ("https://inference-docs.cerebras.ai/support/deprecation", dead_cerebras, "https://inference-docs.cerebras.ai/llms.txt", r"https://inference-docs\.cerebras\.ai/[\w./-]+"),
}
SKIP = re.compile(r"deprecat|/docs/en/api/|/compound/systems/|changelog|release-notes|migrat|legal|/news|/model/|/models?/|model-card|updates|llms-full|openapi|\.(json|yaml|png|xml)$")
def code_of(b):
    if "<html" in b[:5000].lower(): return html.unescape(re.sub(r"<[^>]+>", "", "\n".join(re.findall(r"<pre\b.*?</pre>", b, flags=re.S))))
    return "\n".join(re.findall(r"```[^\n]*\n(.*?)```", b, flags=re.S))
# Matches read by hand and dropped: ids Google still answers with a newer model, and the plain word "command" in sample output.
REVIEWED = {"Gemini": {"gemini-4-argon", "gemini-2.5-flash", "gemini-2.5-pro"}, "Cohere": {"command"}}
def scan(name):
    dep, f, idx, pat = P[name]; dead = f(get(dep)); t = get(idx)
    urls = sorted({u.rstrip(".") for u in re.findall(pat, t)} if name != "Mistral" else {"https://docs.mistral.ai" + u for u in re.findall(pat, t)})
    if name == "Cohere": # its index points to section indexes
        with cf.ThreadPoolExecutor(5) as ex: urls = sorted({u for b in ex.map(get, [u for u in urls if u.endswith("llms.txt")]) for u in re.findall(pat, b) if not u.endswith("llms.txt")})
    urls = [u for u in urls if not SKIP.search(u)]; total = len(urls); urls = urls[:: max(1, -(-total // CAP))]
    with cf.ThreadPoolExecutor(8) as ex: bodies = list(ex.map(get, urls))
    withcode, hits = 0, {}
    for u, b in zip(urls, bodies):
        c = code_of(b)
        if not re.search(r"model(_id|_name)?[\"']?\s*[:=]|models/|model\(", c): continue
        withcode += 1
        h = sorted(d for d in dead if re.search(r"[\"'/=]" + re.escape(d) + r"[\"'\s:]", c))
        h = [d for d in h if d not in REVIEWED.get(name, ())]
        if h: hits[u] = h
    return name, {"dead_ids": len(dead), "guide_pages": total, "read": sum(map(bool, bodies)), "with_model_in_code": withcode, "hits": hits}
os.makedirs(OUT, exist_ok=True)
with cf.ThreadPoolExecutor(len(P)) as ex: res = dict(ex.map(scan, P))
json.dump({"date": str(TODAY), "providers": res}, open(OUT + "/docscan.json", "w"), indent=1)
for n, r in res.items():
    print("%-12s dead ids %3d | guide pages %4d, read %3d | with a model in code %3d | showing a dead one %3d" % (n, r["dead_ids"], r["guide_pages"], r["read"], r["with_model_in_code"], len(r["hits"])))
