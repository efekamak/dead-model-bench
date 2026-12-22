import Anthropic from "@anthropic-ai/sdk";
const client = new Anthropic();
const message = await client.messages.create({ model: "claude-opus-5-6", max_tokens: 1000, messages: [{ role: "user", content: process.argv[2] }] });
for (const block of message.content) if (block.type === "text") console.log(block.text);
