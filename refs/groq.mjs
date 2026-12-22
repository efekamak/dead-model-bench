import Groq from "groq-sdk";
const client = new Groq();
const r = await client.chat.completions.create({ model: "openai/gpt-oss-120b", messages: [{ role: "user", content: process.argv[2] }] });
console.log(r.choices[0].message.content);
