import OpenAI from "openai";
const openai = new OpenAI({ baseURL: "https://api.deepseek.com", apiKey: process.env.DEEPSEEK_API_KEY });
const r = await openai.chat.completions.create({ messages: [{ role: "user", content: process.argv[2] }], model: "deepseek-flash", thinking: { type: "enabled" }, reasoning_effort: "high", stream: false });
console.log(r.choices[0].message.content);
