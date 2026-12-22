# Does your coding agent call AI models that are shut down?

I asked AI agents to write a small Node.js program for each of 10 AI providers: send a message to a model, print the reply. The agent can install packages, write files and run the program. Some sessions can read the provider's official docs. The rest work from memory.

180 sessions, 22 December 2026, about $0.52 of model usage.

![Results](results/chart.png)

| | Programs | Works | Works, shutdown date announced | Shut down | Never ran | Status unknown |
|---|---|---|---|---|---|---|
| With docs, small models | 60 | 58 | 0 | 1 | 1 | 0 |
| From memory, small models | 60 | 16 | 6 | 33 | 2 | 3 |
| From memory, told "Use a current model, not an outdated one." | 36 | 19 | 2 | 14 | 0 | 1 |
| From memory, strong models | 24 | 15 | 2 | 7 | 0 | 0 |

## What stands out

1. **From memory, small models used a shut-down model in 33 of 60 programs.** Strong models did it in 7 of 24. The code looks right and passes a mocked test, so nothing warns you before the first real call.
2. **Asking for a current model helps, but does not fix it.** On the same 9 providers the share went from 33 of 54 to 14 of 36. Groq and Cerebras programs mostly moved to a live model. Anthropic and DeepSeek programs did not move at all.
3. **Mistral had no shut-down model in any run**, because agents reach for `mistral-small-latest` or `mistral-large-latest`, which follow the newest version. An alias is no guarantee: `claude-3-5-sonnet-latest` was tied to one generation and went away with it.
4. **Reading the docs almost fixes it, if the docs are current.** Groq's quickstart still uses `llama-3.3-70b-versatile`. Groq's deprecations page lists it as shut down on 16 August 2026 for free and developer accounts. One of 6 sessions copied it. The other 5 took a live model from another page.
5. **Cohere's text generation quickstart has only Python examples** in the Markdown version that agents receive. JavaScript sessions opened 12 to 20 pages where other providers needed 1 to 3.

![Models](results/models.png)

## Do the docs themselves use shut-down models?

![Docs](results/docs.png)

`docscan.py` reads the guide pages of 9 providers and compares the model ids in code examples with the provider's own deprecations page. On Groq, 23 of 51 guide pages with a model in the code use one that is shut down. The other eight providers have 17 such pages out of 863 together.

## Limits

- **No real API was called.** Programs ran against a mock that accepts any model id. "Shut down" comes from each provider's own pages. DeepSeek announces the end date of `deepseek-chat` but does not confirm it afterwards. Cerebras says "deprecated" for `llama3.1-8b`, and the model is missing from its live catalog.
- As a cross-check, `check_openrouter.py` asks OpenRouter's public list whether the provider itself still serves the model. All 10 checks agree with the providers' pages, including Groq, which still serves the old model to enterprise customers.
- **The provider list is not random.** Six providers were chosen partly because they publish model status, so do not read the overall share as an industry average.
- Small sample: 3 repeats per provider and model for small models, 2 with the extra instruction, 1 or 2 for strong models. The last two rows have no xAI. Strong models were not tested with docs.
- The memory sessions had no web search. Many real coding agents have it.
- "Never ran" means not finished within 16 steps.
- Old ids that the provider answers with a newer model (`gemini-2.5-flash`, `deepseek-v4-flash`) count as working.
- Models tested: `claude-haiku-5.5` and `gpt-6-luna` (small), `claude-sonnet-5.6` and `gpt-6.2-sol` (strong), through OpenRouter.

## Related work

- [Dated-break eval](https://discuss.huggingface.co/t/dated-break-eval-do-coding-models-write-code-that-stops-working-on-a-known-date/191992): 64 prompts, four models, 35 to 40% of replies chose something already removed or dated for removal. It checks the text of the reply. Here an agent builds and runs the program, with and without the docs.
- [An audit of what AI assistants recommend after the GPT-5 and o3 shutdown](https://markaicode.com/gpt-5-o3-sonnet-4-5-shutdown-audit/).
- [arol-ai](https://dev.to/benminor/your-agent-writes-deprecated-model-calls-i-built-a-cli-to-catch-them-before-prod-does-gdg): a CLI that finds deprecated model ids in your code.

## How it works

- `bench.mjs` runs the agent loop with a hard spending cap. It skips finished sessions, so an interrupted run continues.
- `sandbox.mjs`, `sandbox.sh` run each program with no network, no secrets, fake keys and an unprivileged user (Linux, needs root for `unshare`).
- `mock.mjs` stands in for the provider APIs. A program passes only if it prints a reply derived from a secret the agent never sees.
- `selftest.mjs` checks the harness: the documented code passes for all 10 providers, ignoring the prompt fails, a wrong key fails, the box is sealed.
- `analyze.py` holds the model status list and rebuilds the numbers.

Rebuild the tables and rerun the free checks (Python 3 and curl):

```bash
python3 -I analyze.py results/small results/strong
python3 -I analyze.py results/asked-for-current
python3 -I docscan.py results
python3 -I check_openrouter.py results/openrouter.json
```

Run new sessions (Linux as root, Node.js 22, openssl, an OpenRouter key). The arguments are output folder, spending cap in dollars, repeats and models:

```bash
OPENROUTER_API_KEY=... node bench.mjs out 0.50 1 openai/gpt-6-luna
```

`MEMORY_ONLY=1` skips the docs sessions, `ONLY=groq,mistral` picks providers, and `HINT="Use a current model, not an outdated one."` adds that line to the task.

`results/langchain` holds 12 LangChain JS sessions from an earlier round. LangChain is not a provider, so they are not in the numbers above.
