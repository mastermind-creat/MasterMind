const { mastermindcreat } = require('../commandHandler');
const { getAntiSpamSettings, updateAntiSpamSettings } = require('../database/antispam');
const { getAntiTagSettings, toggleAntiTag } = require('../database/antitag');
const { getAntiStickerSettings, toggleAntiSticker } = require('../database/antisticker');
const { getAntiBotSettings, toggleAntiBot } = require('../database/antibots');
const { getAntiStatusMentionSettings, toggleAntiStatusMention } = require('../database/antistatusmention');
const { getAntiStatusPostSettings, toggleAntiStatusPost } = require('../database/antistatuspost');
const {
    getAntiBadSettings,
    updateAntiBadSettings,
    addBadWord,
    removeBadWord,
    getBadWords,
} = require('../database/antibad');

function requireGroupAdmin({ isGroup, isAdmin, isSuperUser, reply }) {
    if (!isGroup) {
        reply('👥 This command can only be used in groups.');
        return false;
    }
    if (!isAdmin && !isSuperUser) {
        reply('⛔ Group admins only.');
        return false;
    }
    return true;
}

function normalizeAction(input, fallback = 'warn') {
    const val = String(input || fallback).toLowerCase();
    if (val === 'kick') return 'remove';
    return ['warn', 'delete', 'remove'].includes(val) ? val : fallback;
}

mastermindcreat(
    {
        pattern: 'antispam',
        category: 'Moderation',
        desc: 'Rate-limit flooding (on/off [warn|delete|remove] [msgs] [secs])',
        react: '🛡️',
    },
    async (ctx) => {
        if (!requireGroupAdmin(ctx)) return;
        const status = String(ctx.args[0] || '').toLowerCase();
        if (!['on', 'off'].includes(status)) {
            const cur = await getAntiSpamSettings(ctx.chatJid);
            return ctx.reply(
                `AntiSpam: *${cur?.status || 'off'}*\n• Action: *${cur?.action || 'warn'}*\n• Limit: *${cur?.message_limit || 5}* msgs / *${cur?.time_window || 5}*s\nUsage: antispam on|off [warn|delete|remove] [msgs] [secs]`
            );
        }
        const action = normalizeAction(ctx.args[1], 'warn');
        const msgLimit = Number(ctx.args[2]);
        const timeWin = Number(ctx.args[3]);
        const updates = {
            status,
            action,
            groupName: ctx.groupMetadata?.subject || '',
        };
        if (Number.isInteger(msgLimit) && msgLimit >= 2 && msgLimit <= 30) {
            updates.message_limit = msgLimit;
        }
        if (Number.isInteger(timeWin) && timeWin >= 2 && timeWin <= 60) {
            updates.time_window = timeWin;
        }
        const saved = await updateAntiSpamSettings(ctx.chatJid, updates);
        await ctx.reply(
            `✅ AntiSpam turned *${status}* (action: *${action}*, limit: *${saved?.message_limit || 5}* msgs / *${saved?.time_window || 5}*s).`
        );
    }
);

mastermindcreat(
    {
        pattern: 'antitag',
        category: 'Moderation',
        desc: 'Block mass mentions (on/off [delete|warn|remove] [maxMentions])',
        react: '🚫',
    },
    async (ctx) => {
        if (!requireGroupAdmin(ctx)) return;
        const status = String(ctx.args[0] || '').toLowerCase();
        if (!['on', 'off'].includes(status)) {
            const cur = await getAntiTagSettings(ctx.chatJid);
            return ctx.reply(
                `AntiTag: *${cur?.status || 'off'}* (action: *${cur?.action || 'delete'}*, max mentions: *${cur?.allowed_mentions ?? 0}*)\nUsage: antitag on|off [delete|warn|remove] [maxMentions]`
            );
        }
        const action = normalizeAction(ctx.args[1], 'delete');
        const maxArg = ctx.args[2] !== undefined ? Number(ctx.args[2]) : 0;
        const allowed = Number.isInteger(maxArg) && maxArg >= 0 && maxArg <= 50 ? maxArg : 0;
        await toggleAntiTag(ctx.chatJid, ctx.groupMetadata?.subject || '', status, action, 3, allowed);
        await ctx.reply(`✅ AntiTag turned *${status}* (action: *${action}*, max mentions: *${allowed}*).`);
    }
);

mastermindcreat(
    {
        pattern: 'antisticker',
        category: 'Moderation',
        desc: 'Block stickers in group (on/off [delete|warn|remove])',
        react: '🛑',
    },
    async (ctx) => {
        if (!requireGroupAdmin(ctx)) return;
        const status = String(ctx.args[0] || '').toLowerCase();
        if (!['on', 'off'].includes(status)) {
            const cur = await getAntiStickerSettings(ctx.chatJid);
            return ctx.reply(
                `AntiSticker: *${cur?.status || 'off'}* (action: *${cur?.action || 'delete'}*)\nUsage: antisticker on|off [delete|warn|remove]`
            );
        }
        const action = normalizeAction(ctx.args[1], 'delete');
        await toggleAntiSticker(ctx.chatJid, ctx.groupMetadata?.subject || '', status, action, 3);
        await ctx.reply(`✅ AntiSticker turned *${status}* (action: *${action}*).`);
    }
);

mastermindcreat(
    {
        pattern: 'antibots',
        alias: ['antibot'],
        category: 'Moderation',
        desc: 'Block other bot accounts in group (on/off [delete|warn|remove])',
        react: '🤖',
    },
    async (ctx) => {
        if (!requireGroupAdmin(ctx)) return;
        const status = String(ctx.args[0] || '').toLowerCase();
        if (!['on', 'off'].includes(status)) {
            const cur = await getAntiBotSettings(ctx.chatJid);
            return ctx.reply(
                `AntiBots: *${cur?.status || 'off'}* (action: *${cur?.action || 'delete'}*)\nUsage: antibots on|off [delete|warn|remove]`
            );
        }
        const action = normalizeAction(ctx.args[1], 'delete');
        await toggleAntiBot(ctx.chatJid, ctx.groupMetadata?.subject || '', status, action, 3);
        await ctx.reply(`✅ AntiBots turned *${status}* (action: *${action}*).`);
    }
);

mastermindcreat(
    {
        pattern: 'antistatusmention',
        category: 'Moderation',
        desc: 'Block group status mentions (on/off [warn|delete|remove])',
        react: '📵',
    },
    async (ctx) => {
        if (!requireGroupAdmin(ctx)) return;
        const status = String(ctx.args[0] || '').toLowerCase();
        if (!['on', 'off'].includes(status)) {
            const cur = await getAntiStatusMentionSettings(ctx.chatJid);
            return ctx.reply(
                `AntiStatusMention: *${cur?.status || 'off'}* (action: *${cur?.action || 'warn'}*)\nUsage: antistatusmention on|off [warn|delete|remove]`
            );
        }
        const action = normalizeAction(ctx.args[1], 'warn');
        await toggleAntiStatusMention(ctx.chatJid, ctx.groupMetadata?.subject || '', status, action, 3);
        await ctx.reply(`✅ AntiStatusMention turned *${status}* (action: *${action}*).`);
    }
);

mastermindcreat(
    {
        pattern: 'antistatuspost',
        category: 'Moderation',
        desc: 'Block status reposts in group (on/off [warn|delete|remove])',
        react: '🚧',
    },
    async (ctx) => {
        if (!requireGroupAdmin(ctx)) return;
        const status = String(ctx.args[0] || '').toLowerCase();
        if (!['on', 'off'].includes(status)) {
            const cur = await getAntiStatusPostSettings(ctx.chatJid);
            return ctx.reply(
                `AntiStatusPost: *${cur?.status || 'off'}* (action: *${cur?.action || 'warn'}*)\nUsage: antistatuspost on|off [warn|delete|remove]`
            );
        }
        const action = normalizeAction(ctx.args[1], 'warn');
        await toggleAntiStatusPost(ctx.chatJid, ctx.groupMetadata?.subject || '', status, action, 3);
        await ctx.reply(`✅ AntiStatusPost turned *${status}* (action: *${action}*).`);
    }
);

mastermindcreat(
    {
        pattern: 'antibad',
        category: 'Moderation',
        desc: 'Toggle bad-word filter (on/off [warn|delete|remove])',
        react: '🤬',
    },
    async (ctx) => {
        if (!requireGroupAdmin(ctx)) return;
        const status = String(ctx.args[0] || '').toLowerCase();
        if (!['on', 'off'].includes(status)) {
            const cur = await getAntiBadSettings(ctx.chatJid);
            return ctx.reply(
                `AntiBad: *${cur?.status || 'off'}* (action: *${cur?.action || 'warn'}*)\nUsage: antibad on|off [warn|delete|remove]`
            );
        }
        const action = normalizeAction(ctx.args[1], 'warn');
        await updateAntiBadSettings(ctx.chatJid, {
            status,
            action,
            groupName: ctx.groupMetadata?.subject || '',
        });
        await ctx.reply(`✅ AntiBad turned *${status}* (action: *${action}*).`);
    }
);

mastermindcreat(
    {
        pattern: 'addbadword',
        category: 'Moderation',
        desc: 'Add a word to this group bad-word filter',
        react: '➕',
    },
    async (ctx) => {
        if (!requireGroupAdmin(ctx)) return;
        const word = String(ctx.text || '').trim().slice(0, 60);
        if (!word) return ctx.reply('Usage: addbadword <word>');
        const res = await addBadWord(ctx.chatJid, word, ctx.sender);
        await ctx.reply(res?.success ? `✅ Added *"${word.toLowerCase()}"* to bad-word filter.` : `ℹ️ ${res?.message || 'Could not add word.'}`);
    }
);

mastermindcreat(
    {
        pattern: 'delbadword',
        category: 'Moderation',
        desc: 'Remove a word from this group bad-word filter',
        react: '➖',
    },
    async (ctx) => {
        if (!requireGroupAdmin(ctx)) return;
        const word = String(ctx.text || '').trim().slice(0, 60);
        if (!word) return ctx.reply('Usage: delbadword <word>');
        const ok = await removeBadWord(ctx.chatJid, word);
        await ctx.reply(ok ? `✅ Removed *"${word.toLowerCase()}"*.` : 'Word not found in filter list.');
    }
);

mastermindcreat(
    {
        pattern: 'badwords',
        category: 'Moderation',
        desc: 'List filtered words for this group',
        react: '📋',
    },
    async (ctx) => {
        if (!requireGroupAdmin(ctx)) return;
        const words = await getBadWords(ctx.chatJid);
        await ctx.reply(words.length ? `🚫 *Filtered Words*\n${words.map((w) => `• ${w}`).join('\n')}` : 'No bad words configured for this group.');
    }
);
