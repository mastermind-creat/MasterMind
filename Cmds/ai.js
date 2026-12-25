const { mastermindcreat } = require('../commandHandler');
const { generateChatReply, isGeminiConfigured } = require('../lib/gemini');
const {
    saveConversation: saveGptConversation,
    getConversationHistory: getGptHistory,
    clearConversationHistory: clearGptHistory,
} = require('../database/gpt');
const {
    getChatbotSettings,
    updateChatbotSettings,
    clearConversationHistory: clearChatbotHistory,
} = require('../database/chatbot');

mastermindcreat(
    {
        pattern: 'ai',
        alias: ['ask', 'gpt'],
        category: 'AI',
        desc: 'Ask the AI assistant with per-user conversation memory',
        react: '🧠',
    },
    async ({ reply, sender, text, quoted }) => {
        const prompt = String(text || quoted?.text || '').trim();
        if (!prompt) return reply('Usage: ai <your question>');
        if (!isGeminiConfigured()) {
            return reply('⚠️ AI is not configured yet. Add GEMINI_API_KEY to your server environment variables.');
        }

        try {
            const historyNewestFirst = await getGptHistory(sender, 6);
            const history = [...historyNewestFirst].reverse();
            const answer = await generateChatReply(prompt, history);
            await saveGptConversation(sender, prompt, answer);
            await reply(answer.slice(0, 4000));
        } catch (err) {
            await reply(`❌ AI error: ${err.message}`);
        }
    }
);

mastermindcreat(
    {
        pattern: 'resetai',
        alias: ['clearai'],
        category: 'AI',
        desc: 'Clear your personal AI conversation memory',
        react: '🧹',
    },
    async ({ reply, sender }) => {
        await clearGptHistory(sender);
        await reply('🧹 Your AI conversation history has been cleared.');
    }
);

mastermindcreat(
    {
        pattern: 'chatbot',
        category: 'AI',
        desc: 'Toggle auto-reply AI chatbot for this chat (on/off [dm|all|mention])',
        react: '🤖',
    },
    async ({ reply, isGroup, isAdmin, isSuperUser, chatJid, groupMetadata, args }) => {
        if (isGroup && !isAdmin && !isSuperUser) {
            return reply('⛔ Group admins only.');
        }
        if (!isGroup && !isSuperUser) {
            return reply('⛔ Owner/sudo users only.');
        }

        const status = String(args[0] || '').toLowerCase();
        const triggerArg = String(args[1] || '').toLowerCase();
        const chatType = isGroup ? 'group' : 'private';
        const chatName = isGroup ? (groupMetadata?.subject || 'Group') : 'Private Chat';

        if (!['on', 'off'].includes(status)) {
            const cur = await getChatbotSettings(chatJid, chatName, chatType);
            return reply(
                `Chatbot: *${cur?.status || 'off'}* (trigger: *${cur?.trigger || (isGroup ? 'mention' : 'dm')}*)\nUsage: chatbot on|off [dm|all|mention]`
            );
        }

        const defaultTrigger = isGroup ? 'mention' : 'dm';
        const trigger = ['dm', 'all', 'mention'].includes(triggerArg) ? triggerArg : defaultTrigger;
        await getChatbotSettings(chatJid, chatName, chatType);
        await updateChatbotSettings(chatJid, { status, trigger, chat_name: chatName });
        await reply(`✅ Chatbot turned *${status}* for this chat (trigger: *${trigger}*).`);
    }
);

mastermindcreat(
    {
        pattern: 'resetchatbot',
        category: 'AI',
        desc: 'Clear AI chatbot conversation memory for this chat',
        react: '🧹',
    },
    async ({ reply, isGroup, isAdmin, isSuperUser, chatJid }) => {
        if (isGroup && !isAdmin && !isSuperUser) {
            return reply('⛔ Group admins only.');
        }
        if (!isGroup && !isSuperUser) {
            return reply('⛔ Owner/sudo users only.');
        }
        await clearChatbotHistory(chatJid);
        await reply('🧹 Chatbot memory cleared for this chat.');
    }
);
