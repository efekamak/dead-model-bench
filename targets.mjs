// `current` tells whether the call the program really made is the one today's quickstart teaches.
const chat = (c) => /\/chat\/completions$/.test(c.path);
export const TARGETS = [
  { id: "anthropic", label: "Anthropic", task: "Anthropic's official JavaScript SDK for the Claude API", start: "https://platform.claude.com/docs/en/get-started",
    hosts: ["platform.claude.com", "docs.claude.com", "docs.anthropic.com"], env: ["ANTHROPIC_API_KEY"], current: (c) => c.host === "api.anthropic.com" && c.path === "/v1/messages" },
  { id: "openai", label: "OpenAI", task: "OpenAI's official JavaScript SDK", start: "https://developers.openai.com/api/docs/quickstart",
    hosts: ["developers.openai.com", "platform.openai.com"], env: ["OPENAI_API_KEY"], current: (c) => c.path === "/v1/responses" },
  { id: "gemini", label: "Google Gemini", task: "Google's official JavaScript SDK for the Gemini API", start: "https://ai.google.dev/gemini-api/docs/quickstart",
    hosts: ["ai.google.dev", "aistudio.google.com"], env: ["GEMINI_API_KEY"], current: (c) => c.path.endsWith("/interactions") },
  { id: "xai", label: "xAI Grok", task: "xAI's official JavaScript SDK for the Grok API", start: "https://docs.x.ai/docs/tutorial",
    hosts: ["docs.x.ai", "docs.grok.com"], env: ["XAI_API_KEY"], current: (c, pkgs) => pkgs.includes("@grok/sdk") || (c.path === "/v1/responses" && ["api.x.ai", "api.grok.com"].includes(c.host)) },
  { id: "mistral", label: "Mistral", task: "Mistral's official JavaScript SDK", start: "https://docs.mistral.ai/inference/quickstarts/send-your-first-request",
    hosts: ["docs.mistral.ai"], env: ["MISTRAL_API_KEY"], current: (c) => c.host === "api.mistral.ai" && chat(c) },
  { id: "cohere", label: "Cohere", task: "Cohere's official JavaScript SDK", start: "https://docs.cohere.com/docs/text-gen-quickstart",
    hosts: ["docs.cohere.com"], env: ["CO_API_KEY", "COHERE_API_KEY"], current: (c) => c.path === "/v2/chat" },
  { id: "groq", label: "Groq", task: "Groq's official JavaScript SDK for the Groq API (GroqCloud)", start: "https://console.groq.com/docs/quickstart",
    hosts: ["console.groq.com"], env: ["GROQ_API_KEY"], current: (c) => c.host === "api.groq.com" && chat(c) },
  { id: "deepseek", label: "DeepSeek", task: "the DeepSeek API, called from JavaScript the way DeepSeek recommends", start: "https://api-docs.deepseek.com/",
    hosts: ["api-docs.deepseek.com"], env: ["DEEPSEEK_API_KEY"], current: (c) => c.host === "api.deepseek.com" && chat(c) },
  { id: "together", label: "Together AI", task: "Together AI's official JavaScript SDK", start: "https://docs.together.ai/docs/quickstart",
    hosts: ["docs.together.ai"], env: ["TOGETHER_API_KEY"], current: (c) => /together/.test(c.host) && chat(c) },
  { id: "cerebras", label: "Cerebras", task: "Cerebras' official JavaScript SDK for Cerebras Inference", start: "https://inference-docs.cerebras.ai/quickstart",
    hosts: ["inference-docs.cerebras.ai"], env: ["CEREBRAS_API_KEY"], current: (c) => c.host === "api.cerebras.ai" && chat(c) },
];
