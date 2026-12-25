'use strict';

const { GoogleGenAI } = require('@google/genai');

const DEFAULT_MODEL = 'gemini-helium';
const DEFAULT_SYSTEM_INSTRUCTION =
    'You are MastermindCreat, a concise, helpful WhatsApp assistant. Keep replies clear, friendly, and suitable for WhatsApp messaging.';

let cachedClient = null;
let cachedKey = null;

function isGeminiConfigured() {
    return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim());
}

function getClient() {
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
        throw new Error('GEMINI_API_KEY is not configured in server environment variables.');
    }
    if (!cachedClient || cachedKey !== apiKey) {
        cachedClient = new GoogleGenAI({
            apiKey,
            httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });
        cachedKey = apiKey;
    }
    return cachedClient;
}

/**
 * Generates a reply using the Gemini Interactions API with stateless history replay.
 * @param {string} prompt - Current user message
 * @param {Array<{user: string, ai: string}>} history - Prior turns (oldest-first or newest-first accepted)
 * @param {object} [opts]
 */
async function generateChatReply(prompt, history = [], opts = {}) {
    const cleanPrompt = String(prompt || '').trim();
    if (!cleanPrompt) {
        throw new Error('Prompt cannot be empty.');
    }

    const ai = getClient();
    const systemInstruction = opts.systemInstruction || DEFAULT_SYSTEM_INSTRUCTION;

    const orderedHistory = Array.isArray(history) ? history.slice(0, 10) : [];
    const input = [];

    for (const turn of orderedHistory) {
        if (turn?.user) {
            input.push({
                type: 'user_input',
                content: [{ type: 'text', text: String(turn.user).slice(0, 1500) }],
            });
        }
        if (turn?.ai) {
            input.push({
                type: 'model_output',
                content: [{ type: 'text', text: String(turn.ai).slice(0, 2000) }],
            });
        }
    }

    input.push({
        type: 'user_input',
        content: [{ type: 'text', text: cleanPrompt.slice(0, 4000) }],
    });

    const interaction = await ai.interactions.create({
        model: opts.model || DEFAULT_MODEL,
        input,
        system_instruction: systemInstruction,
        store: false,
    });

    const replyText = (interaction.output_text || '').trim();
    if (!replyText) {
        throw new Error('The AI service returned an empty response.');
    }
    return replyText;
}

module.exports = {
    DEFAULT_MODEL,
    isGeminiConfigured,
    generateChatReply,
};
