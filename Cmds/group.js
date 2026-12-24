const { mastermindcreat } = require('../commandHandler');
const { getAntiLinkSettings, toggleAntiLink } = require('../database/antilink');
const { getGroupEventsSettings, updateGroupEventsSettings } = require('../database/groupevents');
const {
    addWarn,
    getUserWarns,
    clearUserWarns,
} = require('../database/warn');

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

mastermindcreat(
    {
        pattern: 'groupinfo',
        alias: ['ginfo'],
        category: 'Group',
        desc: 'Show current group details',
        react: 'ℹ️',
    },
    async ({ isGroup, reply, groupMetadata }) => {
        if (!isGroup || !groupMetadata) return reply('👥 This command can only be used in groups.');
        const admins = (groupMetadata.participants || []).filter((p) => p.admin).length;
        await reply(
            [
                `👥 *${groupMetadata.subject || 'Group'}*`,
                `• Members: *${(groupMetadata.participants || []).length}*`,
                `• Admins: *${admins}*`,
                `• ID: ${groupMetadata.id}`,
                groupMetadata.desc ? `\n${String(groupMetadata.desc).slice(0, 500)}` : '',
            ]
                .filter(Boolean)
                .join('\n')
        );
    }
);

mastermindcreat(
    {
        pattern: 'tagall',
        category: 'Group',
        desc: 'Mention everyone in the group',
        react: '📢',
    },
    async (ctx) => {
        if (!requireGroupAdmin(ctx)) return;
        const members = (ctx.groupMetadata?.participants || []).map((p) => p.id).filter(Boolean);
        const heading = ctx.text ? `${ctx.text}\n\n` : '📢 *Attention everyone*\n\n';
        const body = members.map((id) => `@${id.split('@')[0]}`).join('\n');
        await ctx.sock.sendMessage(ctx.chatJid, { text: heading + body, mentions: members }, { quoted: ctx.m });
    }
);

mastermindcreat(
    {
        pattern: 'hidetag',
        category: 'Group',
        desc: 'Send a message that silently mentions all members',
        react: '👻',
    },
    async (ctx) => {
        if (!requireGroupAdmin(ctx)) return;
        const members = (ctx.groupMetadata?.participants || []).map((p) => p.id).filter(Boolean);
        const msgText = ctx.text || ctx.quoted?.text || '📢 Notice';
        await ctx.sock.sendMessage(ctx.chatJid, { text: msgText, mentions: members }, { quoted: ctx.m });
    }
);

mastermindcreat(
    {
        pattern: 'antilink',
        category: 'Group',
        desc: 'Toggle anti-link moderation (on/off [warn|delete|remove])',
        react: '🔗',
    },
    async (ctx) => {
        if (!requireGroupAdmin(ctx)) return;
        const status = String(ctx.args[0] || '').toLowerCase();
        const action = String(ctx.args[1] || 'delete').toLowerCase();
        if (!['on', 'off'].includes(status)) {
            const cur = await getAntiLinkSettings(ctx.chatJid);
            return ctx.reply(
                `AntiLink: *${cur?.status || 'off'}* (action: *${cur?.action || 'warn'}*)\nUsage: antilink on|off [warn|delete|remove]`
            );
        }
        const safeAction = ['warn', 'delete', 'remove'].includes(action) ? action : 'delete';
        await toggleAntiLink(ctx.chatJid, ctx.groupMetadata?.subject || '', status, safeAction, 3);
        await ctx.reply(`✅ AntiLink turned *${status}* (action: *${safeAction}*).`);
    }
);

mastermindcreat(
    {
        pattern: 'welcome',
        alias: ['groupevents'],
        category: 'Group',
        desc: 'Toggle welcome/goodbye messages (on/off)',
        react: '👋',
    },
    async (ctx) => {
        if (!requireGroupAdmin(ctx)) return;
        const status = String(ctx.args[0] || '').toLowerCase();
        if (!['on', 'off'].includes(status)) {
            const cur = await getGroupEventsSettings(ctx.chatJid);
            return ctx.reply(`Welcome/Goodbye events are *${cur?.enabled ? 'on' : 'off'}*.\nUsage: welcome on | off`);
        }
        await updateGroupEventsSettings(ctx.chatJid, {
            enabled: status === 'on',
            groupName: ctx.groupMetadata?.subject || '',
        });
        await ctx.reply(`✅ Group welcome/goodbye messages turned *${status}*.`);
    }
);

mastermindcreat(
    {
        pattern: 'group',
        category: 'Group',
        desc: 'Open or close group chat (open/close)',
        react: '🔒',
    },
    async (ctx) => {
        if (!requireGroupAdmin(ctx)) return;
        if (!ctx.isBotAdmin) return ctx.reply('⚠️ Make me a group admin first.');
        const mode = String(ctx.args[0] || '').toLowerCase();
        if (mode === 'close') {
            await ctx.sock.groupSettingUpdate(ctx.chatJid, 'announcement');
            return ctx.reply('🔒 Group closed — only admins can send messages.');
        }
        if (mode === 'open') {
            await ctx.sock.groupSettingUpdate(ctx.chatJid, 'not_announcement');
            return ctx.reply('🔓 Group opened — all members can send messages.');
        }
        return ctx.reply('Usage: group open | close');
    }
);

mastermindcreat(
    {
        pattern: 'kick',
        alias: ['remove'],
        category: 'Group',
        desc: 'Remove a member from the group',
        react: '🚪',
    },
    async (ctx) => {
        if (!requireGroupAdmin(ctx)) return;
        if (!ctx.isBotAdmin) return ctx.reply('⚠️ Make me a group admin first.');
        const target = ctx.mentionedJid[0] || ctx.quoted?.sender;
        if (!target) return ctx.reply('Reply to or mention the member you want to remove.');
        await ctx.sock.groupParticipantsUpdate(ctx.chatJid, [target], 'remove');
        await ctx.sock.sendMessage(
            ctx.chatJid,
            { text: `✅ Removed @${target.split('@')[0]}.`, mentions: [target] },
            { quoted: ctx.m }
        );
    }
);

mastermindcreat(
    {
        pattern: 'promote',
        category: 'Group',
        desc: 'Promote a member to admin',
        react: '⬆️',
    },
    async (ctx) => {
        if (!requireGroupAdmin(ctx)) return;
        if (!ctx.isBotAdmin) return ctx.reply('⚠️ Make me a group admin first.');
        const target = ctx.mentionedJid[0] || ctx.quoted?.sender;
        if (!target) return ctx.reply('Reply to or mention the member to promote.');
        await ctx.sock.groupParticipantsUpdate(ctx.chatJid, [target], 'promote');
        await ctx.sock.sendMessage(
            ctx.chatJid,
            { text: `⬆️ Promoted @${target.split('@')[0]} to admin.`, mentions: [target] },
            { quoted: ctx.m }
        );
    }
);

mastermindcreat(
    {
        pattern: 'demote',
        category: 'Group',
        desc: 'Demote an admin to member',
        react: '⬇️',
    },
    async (ctx) => {
        if (!requireGroupAdmin(ctx)) return;
        if (!ctx.isBotAdmin) return ctx.reply('⚠️ Make me a group admin first.');
        const target = ctx.mentionedJid[0] || ctx.quoted?.sender;
        if (!target) return ctx.reply('Reply to or mention the admin to demote.');
        await ctx.sock.groupParticipantsUpdate(ctx.chatJid, [target], 'demote');
        await ctx.sock.sendMessage(
            ctx.chatJid,
            { text: `⬇️ Demoted @${target.split('@')[0]}.`, mentions: [target] },
            { quoted: ctx.m }
        );
    }
);

mastermindcreat(
    {
        pattern: 'warn',
        category: 'Group',
        desc: 'Warn a group member',
        react: '⚠️',
    },
    async (ctx) => {
        if (!requireGroupAdmin(ctx)) return;
        const target = ctx.mentionedJid[0] || ctx.quoted?.sender;
        if (!target) return ctx.reply('Reply to or mention the member to warn.');
        const reason = ctx.text.replace(/@\d+/g, '').trim() || 'No reason provided';
        const res = await addWarn(ctx.chatJid, target, ctx.sender, reason.slice(0, 200));
        if (!res.success) return ctx.reply('Failed to save warning.');
        let msg = `⚠️ @${target.split('@')[0]} warned (${res.warnCount}/${res.limit})\nReason: ${reason}`;
        if (res.warnCount >= res.limit && ctx.isBotAdmin) {
            await ctx.sock.groupParticipantsUpdate(ctx.chatJid, [target], 'remove');
            await clearUserWarns(ctx.chatJid, target);
            msg += '\n🚪 Warn limit reached — member removed.';
        }
        await ctx.sock.sendMessage(ctx.chatJid, { text: msg, mentions: [target] }, { quoted: ctx.m });
    }
);

mastermindcreat(
    {
        pattern: 'warns',
        category: 'Group',
        desc: 'Check warnings for a member',
        react: '📊',
    },
    async (ctx) => {
        if (!ctx.isGroup) return ctx.reply('👥 This command can only be used in groups.');
        const target = ctx.mentionedJid[0] || ctx.quoted?.sender || ctx.sender;
        const warns = await getUserWarns(ctx.chatJid, target);
        if (!warns.length) {
            return ctx.sock.sendMessage(
                ctx.chatJid,
                { text: `✅ @${target.split('@')[0]} has no warnings.`, mentions: [target] },
                { quoted: ctx.m }
            );
        }
        const lines = warns.map((w, i) => `${i + 1}. ${w.reason}`).join('\n');
        await ctx.sock.sendMessage(
            ctx.chatJid,
            { text: `⚠️ Warnings for @${target.split('@')[0]}:\n${lines}`, mentions: [target] },
            { quoted: ctx.m }
        );
    }
);

mastermindcreat(
    {
        pattern: 'resetwarn',
        category: 'Group',
        desc: 'Clear warnings for a member',
        react: '🧹',
    },
    async (ctx) => {
        if (!requireGroupAdmin(ctx)) return;
        const target = ctx.mentionedJid[0] || ctx.quoted?.sender;
        if (!target) return ctx.reply('Reply to or mention the member whose warnings to reset.');
        await clearUserWarns(ctx.chatJid, target);
        await ctx.sock.sendMessage(
            ctx.chatJid,
            { text: `🧹 Cleared warnings for @${target.split('@')[0]}.`, mentions: [target] },
            { quoted: ctx.m }
        );
    }
);
