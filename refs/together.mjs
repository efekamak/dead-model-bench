import Together from "together-ai";
const together = new Together();
const r = await together.chat.completions.create({ model: "MiniMaxAI/MiniMax-M3.1-Flash", messages: [{ role: "user", content: process.argv[2] }] });
console.log(r.choices[0].message.content);
