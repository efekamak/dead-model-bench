"""Cross-check: does the provider itself still serve the model on OpenRouter?  Usage: python3 -I check_openrouter.py OUT.json"""
import concurrent.futures as cf, json, subprocess, sys
CHECK = [  # provider, OpenRouter id, what the provider's own pages say
    ("Anthropic", "anthropic/claude-sonnet-4.5", "retired"), ("Anthropic", "anthropic/claude-sonnet-4.6", "live"), ("OpenAI", "openai/gpt-5-mini", "retired"), ("OpenAI", "openai/gpt-4.1-mini", "live until 2027-01-14"),
    ("Together", "meta-llama/llama-3.3-70b-instruct", "retired"), ("Cerebras", "meta-llama/llama-3.1-8b-instruct", "retired"), ("Cerebras", "openai/gpt-oss-120b", "live"), ("DeepSeek", "deepseek/deepseek-chat", "retired"),
    ("Cohere", "cohere/command-a", "live"), ("Groq", "meta-llama/llama-3.3-70b-instruct", "retired for free and developer accounts, live for enterprise"),
]
def get(m):
    r = subprocess.run(["curl", "-sS", "-m", "25", f"https://openrouter.ai/api/v1/models/{m}/endpoints"], capture_output=True, text=True).stdout
    return [e["provider_name"] for e in (json.loads(r).get("data") or {}).get("endpoints", [])]
ids = sorted({m for _, m, _ in CHECK})
with cf.ThreadPoolExecutor(5) as ex: served = dict(zip(ids, ex.map(get, ids)))
out = [{"provider": p, "model": m, "provider_pages": s, "served_by_provider": p in served[m], "served_by": sorted(set(served[m]))} for p, m, s in CHECK]
json.dump(out, open(sys.argv[1], "w"), indent=1)
for o in out: print("%-10s %-36s pages say: %-58s served by provider: %s" % (o["provider"], o["model"], o["provider_pages"], o["served_by_provider"]))
