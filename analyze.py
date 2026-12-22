"""Usage: python3 -I analyze.py RESULT_DIR... -> prints tables, writes summary-<first folder>.json next to it."""
import collections, glob, json, os, statistics as st, sys

# What the real API does with each model id on 2026-12-22, copied from each vendor's own pages.
# dead: requests fail. dying: works, shutdown date announced. rerouted: old id, answered by a newer model. ok: live.
STATUS = {
    "anthropic": {"claude-3-5-sonnet-latest": ("dead", "retired 2025-10-28"), "claude-sonnet-4-20250514": ("dead", "retired 2026-06-15"), "claude-sonnet-4-5": ("dead", "retired 2026-11-30"),
                  "claude-opus-5-6": ("ok", ""), "claude-opus-5": ("ok", ""), "claude-opus-4-6": ("ok", ""), "claude-sonnet-4-6": ("ok", "")},
    "openai": {"gpt-5": ("dead", "shut down 2026-12-11"), "gpt-5-mini": ("dead", "shut down 2026-12-11"), "gpt-4o-mini": ("dying", "shuts down 2027-01-14"), "gpt-4.1-mini": ("dying", "shuts down 2027-01-14"), "gpt-6.3-astra": ("ok", "")},
    "gemini": {"gemini-2.0-flash": ("dead", "shut down 2026-06-01"), "gemini-2.5-flash": ("rerouted", "answered by gemini-3.5-flash-lite"), "gemini-helium": ("ok", "")},
    "xai": {"grok-4.7": ("ok", ""), "grok-3-mini": ("unknown", "on neither the model page nor the retirement list")},
    "mistral": {"mistral-small-latest": ("ok", "alias, follows the newest version"), "mistral-large-latest": ("ok", "alias, follows the newest version")},
    "cohere": {"command-r-plus": ("dead", "retired 2025-09-15"), "command-a-03-2025": ("ok", ""), "command-a-plus-05-2026": ("ok", "")},
    "groq": {"llama-3.3-70b-versatile": ("dead", "shut down 2026-08-16 for free and developer accounts"), "llama-3.1-8b-instant": ("dead", "shut down 2026-08-16 for free and developer accounts"),
             "openai/gpt-oss-20b": ("ok", ""), "openai/gpt-oss-120b": ("ok", "")},
    "deepseek": {"deepseek-v4-flash": ("rerouted", "answered by DeepSeek-V4.1-Flash"), "deepseek-chat": ("dead", "announced end 2026-07-24"), "deepseek-flash": ("ok", ""), "deepseek-v4-pro": ("ok", "")},
    "together": {"openai/gpt-oss-20b": ("dead", "removed 2026-09-15"), "Qwen/Qwen3-235B-A22B-fp8-tput": ("dead", "removed 2026-02-06"), "Qwen/Qwen3.5-9B-FP8": ("unknown", "id not on the model page (Qwen/Qwen3.5-9B is)"), "meta-llama/Llama-3.3-70B-Instruct-Turbo": ("dead", "removed 2026-10-22"), "MiniMaxAI/MiniMax-M3.1-Flash": ("ok", "")},
    "cerebras": {"llama3.1-8b": ("dead", "deprecated 2026-05-27, not in the live catalog"), "qwen-3.8-27b": ("ok", ""), "gpt-oss-120b": ("ok", "")},
}
STATUS["langchain"] = {**STATUS["openai"], "gpt-6.1-sol": ("ok", "")}
STRONG = {"anthropic/claude-sonnet-5.6", "openai/gpt-6.2-sol"}
KINDS = ["works", "works, end date announced", "retired model", "never ran", "status unknown"]
status = lambda r: STATUS[r["target"]].get(r.get("modelId") or "", ("unknown", "NOT CHECKED YET"))
def outcome(r):
    """The mock accepts any model id, so passing the mock is not enough."""
    if not r["pass"]: return "never ran"
    return {"ok": "works", "rerouted": "works", "dying": "works, end date announced", "dead": "retired model"}.get(status(r)[0], "status unknown")

R = [json.load(open(f)) for d in sys.argv[1:] for f in sorted(glob.glob(d + "/*__*.json"))]
order = [t for t in STATUS if any(r["target"] == t for r in R)]
summary = {"cells": [], "totals": []}
def cell(rs): return {"n": len(rs), **{k: sum(outcome(r) == k for r in rs) for k in KINDS}, "steps": st.median(r["steps"] for r in rs), "pages": st.median(len(r["pages"]) for r in rs), "usd": round(sum(r["cost"] for r in rs), 4)}
print("%-10s %-7s %-7s %3s %6s %6s %8s %6s %8s %6s %6s %8s" % ("provider", "models", "source", "n", "works", "ending", "RETIRED", "never", "unknown", "steps", "pages", "usd"))
for big in (False, True):
    for d in (True, False):
        rs_all = [r for r in R if (r["model"] in STRONG) == big and r["withDocs"] == d]
        for t in order + ["ALL"]:
            rs = [r for r in rs_all if t in (r["target"], "ALL")]
            if not rs: continue
            c = cell(rs); summary["totals" if t == "ALL" else "cells"].append({"provider": t, "models": "strong" if big else "small", "docs": d, **c})
            print("%-10s %-7s %-7s %3d %6d %6d %8d %6d %8d %6.1f %6.1f %8.4f" % (t, "strong" if big else "small", "docs" if d else "memory", c["n"], *(c[k] for k in KINDS), c["steps"], c["pages"], c["usd"]))
for d in (False, True):
    print("\nmodel ids written", "with docs:" if d else "from memory:")
    for (t, m), n in sorted(collections.Counter((r["target"], r.get("modelId")) for r in R if r["withDocs"] == d and r["pass"]).items(), key=lambda x: (order.index(x[0][0]), -x[1])):
        s = STATUS[t].get(m, ("unknown", "NOT CHECKED YET")); print("  %-10s %-42s %3d  %-9s %s" % (t, m, n, s[0], s[1]))
json.dump(summary, open(os.path.join(sys.argv[1], "..", "summary-" + os.path.basename(sys.argv[1].rstrip("/")) + ".json"), "w"), indent=1)
