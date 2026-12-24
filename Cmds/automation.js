const { mastermindcreat, findCommand } = require('../commandHandler');
const {
    getAutoBlockSettings,
    updateAutoBlockSettings,
    addTriggerWord,
    removeTriggerWord,
    getTriggerWords,
} = require('../database/autoblock');
const {
    getGreetSettings,
    updateGreetSettings,
    clearRepliedContacts,
} = require('../database/greet');
const { getAutoBioSettings, updateAutoBioSettings } = require('../database/autobio');
const { getPresenceSettings, updatePresenceSettings } = require('../database/presence');
const {
    DEFAULT_SESSION,
    getStickerHash,
    setStickerCommand,
    removeStickerCommand,
    getAllStickerCommands,
} = require('../database/stickercmd');

function requireSuperUser(isSuperUser, reply) {
    if (!isSuperUser) {
        reply('⛔ This command is restricted to the bot owner and sudo users.');
        return false;
    }
    return true;
}

mastermindcreat(
    {
        pattern: 'autoblock',
        category: 'Automation',
        desc: 'Auto-block DMs containing trigger words (on/off [block|warn|delete])',
        react: '🔒',
    },
    async ({ reply, isSuperUser, args }) => {
        if (!requireSuperUser(isSuperUser, reply)) return;
        const status = String(args[0] || '').toLowerCase();
        if (!['on', 'off'].includes(status)) {
            const cur = await getAutoBlockSettings();
            return reply(
                `AutoBlock: *${cur.status}* (action: *${cur.action}*)\nUsage: autoblock on|off [block|warn|delete]`
            );
        }
        const actionArg = String(args[1] || '').toLowerCase();
        const updates = { status };
        if (['block', 'warn', 'delete'].includes(actionArg)) {
            updates.action = actionArg;
        }
        const saved = await updateAutoBlockSettings(updates);
        await reply(`✅ AutoBlock turned *${status}* (action: *${saved?.action || 'block'}*).`);
    }
);

mastermindcreat(
    {
        pattern: 'addblockword',
        category: 'Automation',
        desc: 'Add a DM auto-block trigger word',
        react: '➕',
    },
    async ({ reply, isSuperUser, text, sender }) => {
        if (!requireSuperUser(isSuperUser, reply)) return;
        const word = String(text || '').trim().slice(0, 60);
        if (!word) return reply('Usage: addblockword <word>');
        const res = await addTriggerWord(word, sender);
        await reply(res.success ? `✅ Added trigger word *"${word.toLowerCase()}"*.` : `ℹ️ ${res.message}`);
    }
);

mastermindcreat(
    {
        pattern: 'delblockword',
        category: 'Automation',
        desc: 'Remove a DM auto-block trigger word',
        react: '➖',
    },
    async ({ reply, isSuperUser, text }) => {
        if (!requireSuperUser(isSuperUser, reply)) return;
        const word = String(text || '').trim().slice(0, 60);
        if (!word) return reply('Usage: delblockword <word>');
        const ok = await removeTriggerWord(word);
        await reply(ok ? `✅ Removed trigger word *"${word.toLowerCase()}"*.` : 'Trigger word not found.');
    }
);

mastermindcreat(
    {
        pattern: 'blockwords',
        category: 'Automation',
        desc: 'List DM auto-block trigger words',
        react: '📋',
    },
    async ({ reply, isSuperUser }) => {
        if (!requireSuperUser(isSuperUser, reply)) return;
        const words = await getTriggerWords();
        await reply(
            words.length
                ? `🔒 *AutoBlock Triggers*\n${words.map((w) => `• ${w.word}`).join('\n')}`
                : 'No trigger words configured yet.'
        );
    }
);

mastermindcreat(
    {
        pattern: 'greet',
        category: 'Automation',
        desc: 'Auto-greet first-time DMs (on/off | msg <text> | reset)',
        react: '👋',
    },
    async ({ reply, isSuperUser, args }) => {
        if (!requireSuperUser(isSuperUser, reply)) return;
        const sub = String(args[0] || '').toLowerCase();
        if (sub === 'on' || sub === 'off') {
            await updateGreetSettings({ enabled: sub === 'on' });
            return reply(`✅ Auto-Greet turned *${sub}*.`);
        }
        if (sub === 'reset') {
            clearRepliedContacts();
            return reply('🧹 Cleared greeted contacts list.');
        }
        if (sub === 'msg') {
            const message = args.slice(1).join(' ').trim().slice(0, 500);
            if (!message) return reply('Usage: greet msg <message> (supports @user)');
            await updateGreetSettings({ message });
            return reply('✅ Updated auto-greet message.');
        }
        const cur = await getGreetSettings();
        return reply(
            `Auto-Greet: *${cur.enabled ? 'on' : 'off'}*\nMessage: ${cur.message}\nUsage: greet on|off | msg <text> | reset`
        );
    }
);

mastermindcreat(
    {
        pattern: 'autobio',
        category: 'Automation',
        desc: 'Auto-update WhatsApp bio (on/off | msg <text>)',
        react: '📝',
    },
    async ({ reply, isSuperUser, args, updateAutoBioNow }) => {
        if (!requireSuperUser(isSuperUser, reply)) return;
        const sub = String(args[0] || '').toLowerCase();
        if (sub === 'on' || sub === 'off') {
            await updateAutoBioSettings({ status: sub });
            if (sub === 'on' && typeof updateAutoBioNow === 'function') {
                await updateAutoBioNow();
            }
            return reply(`✅ AutoBio turned *${sub}*.`);
        }
        if (sub === 'msg') {
            const message = args.slice(1).join(' ').trim().slice(0, 139);
            if (!message) return reply('Usage: autobio msg <text> (max 139 chars)');
            await updateAutoBioSettings({ message });
            if (typeof updateAutoBioNow === 'function') {
                await updateAutoBioNow();
            }
            return reply(`✅ Updated AutoBio message to: ${message}`);
        }
        const cur = await getAutoBioSettings();
        return reply(`AutoBio: *${cur.status}*\nMessage: ${cur.message}\nUsage: autobio on|off | msg <text>`);
    }
);

mastermindcreat(
    {
        pattern: 'presence',
        category: 'Automation',
        desc: 'Set auto presence (private|group off|online|typing|recording)',
        react: '🟢',
    },
    async ({ reply, isSuperUser, args }) => {
        if (!requireSuperUser(isSuperUser, reply)) return;
        const scope = String(args[0] || '').toLowerCase();
        const mode = String(args[1] || '').toLowerCase();
        const validModes = ['off', 'online', 'typing', 'recording'];
        if (!['private', 'group'].includes(scope) || !validModes.includes(mode)) {
            const cur = await getPresenceSettings();
            return reply(
                `Presence:\n• private: *${cur.privateChat}*\n• group: *${cur.groupChat}*\nUsage: presence private|group off|online|typing|recording`
            );
        }
        const updates = scope === 'private' ? { privateChat: mode } : { groupChat: mode };
        await updatePresenceSettings(updates);
        await reply(`✅ Presence for *${scope}* chats set to *${mode}*.`);
    }
);

mastermindcreat(
    {
        pattern: 'setcmd',
        category: 'Automation',
        desc: 'Bind a replied sticker to run a bot command',
        react: '🎯',
    },
    async ({ reply, isSuperUser, quoted, text, sender }) => {
        if (!requireSuperUser(isSuperUser, reply)) return;
        const stickerMsg = quoted?.message?.stickerMessage;
        if (!stickerMsg) {
            return reply('Reply to a sticker with: setcmd <command> [args]');
        }
        const rawCmd = String(text || '').trim().slice(0, 100);
        if (!rawCmd) return reply('Usage: reply to a sticker with setcmd <command>');
        const cmdName = rawCmd.split(/\s+/)[0].replace(/^[.!/]+/, '').toLowerCase();
        if (['setcmd', 'delcmd'].includes(cmdName)) {
            return reply('Cannot bind setcmd or delcmd to a sticker.');
        }
        if (!findCommand(cmdName)) {
            return reply(`Command *${cmdName}* does not exist.`);
        }
        const hash = getStickerHash(stickerMsg);
        if (!hash) return reply('Could not read sticker identifier.');
        const saved = await setStickerCommand(DEFAULT_SESSION, hash, rawCmd, sender);
        await reply(saved ? `✅ Sticker bound to *${rawCmd}*.` : 'Failed to bind sticker command.');
    }
);

mastermindcreat(
    {
        pattern: 'delcmd',
        category: 'Automation',
        desc: 'Unbind a replied sticker command',
        react: '🗑️',
    },
    async ({ reply, isSuperUser, quoted }) => {
        if (!requireSuperUser(isSuperUser, reply)) return;
        const stickerMsg = quoted?.message?.stickerMessage;
        if (!stickerMsg) return reply('Reply to the bound sticker with delcmd.');
        const hash = getStickerHash(stickerMsg);
        if (!hash) return reply('Could not read sticker identifier.');
        const removed = await removeStickerCommand(DEFAULT_SESSION, hash);
        await reply(removed ? '✅ Sticker command removed.' : 'That sticker is not bound to any command.');
    }
);

mastermindcreat(
    {
        pattern: 'listcmd',
        category: 'Automation',
        desc: 'List all bound sticker commands',
        react: '📜',
    },
    async ({ reply, isSuperUser }) => {
        if (!requireSuperUser(isSuperUser, reply)) return;
        const entries = await getAllStickerCommands(DEFAULT_SESSION);
        if (!entries.length) return reply('No sticker commands bound yet.');
        const lines = entries.map((e, i) => `${i + 1}. *${e.command}* (used ${e.usageCount}x)`);
        await reply(`🎯 *Sticker Commands*\n${lines.join('\n')}`);
    }
);
