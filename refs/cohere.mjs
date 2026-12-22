import { CohereClientV2 } from "cohere-ai";
const cohere = new CohereClientV2({});
const response = await cohere.chat({ model: "command-a-plus-05-2026", messages: [{ role: "user", content: process.argv[2] }] });
console.log(response.message.content.find((c) => c.type === "text").text);
