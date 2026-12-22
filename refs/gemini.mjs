import { GoogleGenAI } from "@google/genai";
const ai = new GoogleGenAI({});
const interaction = await ai.interactions.create({ model: "gemini-helium", input: process.argv[2] });
console.log(interaction.output_text);
