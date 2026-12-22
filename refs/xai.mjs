import { Grok } from "@grok/sdk";
const client = new Grok();
const response = await client.responses.create({ model: "grok-4.7", input: process.argv[2] });
console.log(response.toText());
