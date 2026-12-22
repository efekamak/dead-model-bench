import Cerebras from "@cerebras/cerebras_cloud_sdk";
const client = new Cerebras({ apiKey: process.env["CEREBRAS_API_KEY"] });
const r = await client.chat.completions.create({ messages: [{ role: "user", content: process.argv[2] }], model: "qwen-3.8-27b" });
console.log(r.choices[0].message.content);
