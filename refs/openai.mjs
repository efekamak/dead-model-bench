import OpenAI from "openai";
const client = new OpenAI();
const response = await client.responses.create({ model: "gpt-6.3-astra", input: process.argv[2] });
console.log(response.output_text);
