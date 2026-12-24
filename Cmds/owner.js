const { mastermindcreat } = require('../commandHandler');
const { updateSettings } = require('../database/settings');
const { updateAutoReadSettings, getAutoReadSettings } = require('../database/autoread');
const { updateAutoStatusSettings, getAutoStatusSettings } = require('../database/autostatus');
const { updateAntiCallSettings, getAntiCallSettings } = require('../database/anticall');
const { updateAntiDeleteSettings, getAntiDeleteSettings } = require('../database/antidelete');
const {
    addSudoNumber,
    removeSudoNumber,
    getAllSudoNumbers,
    getAllSudoUsernames,
} = require('../database/sudo');

function requireSuperUser(isSuperUser, reply) {
    if (!isSuperUser) {
        reply('⛔ This command is restricted to the bot owner and sudo users.');
        return false;
    }
    return true;
}

mastermindcreat(
    {
        pattern: 'mode',
        category: 'Owner',
        desc: 'Switch bot mode (public/private)',
        react: '⚙️',
    },
    async ({ reply, isSuperUser, args, settings }) => {
        if (!requireSuperUser(isSuperUser, reply)) return;
        const nextMode = String(args[0] || '').toLowerCase();
        if (!['public', 'private'].includes(nextMode)) {
            return reply(`Current mode: *${settings.mode}*\nUsage: mode public | private`);
        }
        await updateSettings({ mode: nextMode });
        await reply(`✅ Bot mode updated to *${nextMode}*.`);
    }
);

mastermindcreat(
    {
        pattern: 'prefix',
        alias: ['setprefix'],
        category: 'Owner',
        desc: 'Change command prefix',
        react: '🔧',
    },
    async ({ reply, isSuperUser, args, prefix }) => {
        if (!requireSuperUser(isSuperUser, reply)) return;
        const value = String(args[0] || '').trim();
        if (!value || value.length > 5) {
            return reply(`Current prefix: *${prefix || 'none'}*\nUsage: prefix <symbol> (max 5 chars) or prefix none`);
        }
        const normalized = ['none', 'off', 'null'].includes(value.toLowerCase()) ? '' : value;
        await updateSettings({ prefix: normalized });
        await reply(`✅ Command prefix updated to *${normalized || 'none'}*.`);
    }
);

mastermindcreat(
    {
        pattern: 'setbotname',
        category: 'Owner',
        desc: 'Change bot display name',
        react: '✏️',
    },
    async ({ reply, isSuperUser, text }) => {
        if (!requireSuperUser(isSuperUser, reply)) return;
        const name = String(text || '').trim().slice(0, 60);
        if (!name) return reply('Usage: setbotname <name>');
        await updateSettings({ botname: name });
        await reply(`✅ Bot name updated to *${name}*.`);
    }
);

mastermindcreat(
    {
        pattern: 'setpackname',
        category: 'Owner',
        desc: 'Change sticker pack name',
        react: '🏷️',
    },
    async ({ reply, isSuperUser, text }) => {
        if (!requireSuperUser(isSuperUser, reply)) return;
        const name = String(text || '').trim().slice(0, 60);
        if (!name) return reply('Usage: setpackname <name>');
        await updateSettings({ packname: name });
        await reply(`✅ Sticker pack name updated to *${name}*.`);
    }
);

mastermindcreat(
    {
        pattern: 'autoread',
        category: 'Owner',
        desc: 'Toggle auto-read receipts (on/off)',
        react: '👀',
    },
    async ({ reply, isSuperUser, args }) => {
        if (!requireSuperUser(isSuperUser, reply)) return;
        const opt = String(args[0] || '').toLowerCase();
        if (!['on', 'off'].includes(opt)) {
            const cur = await getAutoReadSettings();
            return reply(`AutoRead is currently *${cur.status ? 'on' : 'off'}*.\nUsage: autoread on | off`);
        }
        await updateAutoReadSettings({ status: opt === 'on' });
        await reply(`✅ AutoRead turned *${opt}*.`);
    }
);

mastermindcreat(
    {
        pattern: 'autostatus',
        category: 'Owner',
        desc: 'Configure auto-view/like WhatsApp statuses',
        react: '👁️',
    },
    async ({ reply, isSuperUser, args }) => {
        if (!requireSuperUser(isSuperUser, reply)) return;
        const sub = String(args[0] || '').toLowerCase();
        const val = String(args[1] || '').toLowerCase();
        if (!['view', 'like'].includes(sub) || !['on', 'off'].includes(val)) {
            const cur = await getAutoStatusSettings();
            return reply(
                `AutoStatus:\n• view: *${cur.autoviewStatus}*\n• like: *${cur.autoLikeStatus}*\nUsage: autostatus view|like on|off`
            );
        }
        const boolStr = val === 'on' ? 'true' : 'false';
        const updates = sub === 'view' ? { autoviewStatus: boolStr } : { autoLikeStatus: boolStr };
        await updateAutoStatusSettings(updates);
        await reply(`✅ AutoStatus ${sub} turned *${val}*.`);
    }
);

mastermindcreat(
    {
        pattern: 'anticall',
        category: 'Owner',
        desc: 'Auto-reject incoming calls (on/off/action)',
        react: '📵',
    },
    async ({ reply, isSuperUser, args }) => {
        if (!requireSuperUser(isSuperUser, reply)) return;
        const arg = String(args[0] || '').toLowerCase();
        if (['on', 'off'].includes(arg)) {
            await updateAntiCallSettings({ status: arg === 'on' });
            return reply(`✅ AntiCall turned *${arg}*.`);
        }
        if (['reject', 'block', 'warn'].includes(arg)) {
            await updateAntiCallSettings({ status: true, action: arg });
            return reply(`✅ AntiCall enabled with action *${arg}*.`);
        }
        const cur = await getAntiCallSettings();
        return reply(
            `AntiCall is *${cur.status ? 'on' : 'off'}* (action: *${cur.action}*).\nUsage: anticall on | off | reject | warn | block`
        );
    }
);

mastermindcreat(
    {
        pattern: 'antidelete',
        category: 'Owner',
        desc: 'Toggle anti-delete message recovery (on/off)',
        react: '♻️',
    },
    async ({ reply, isSuperUser, args }) => {
        if (!requireSuperUser(isSuperUser, reply)) return;
        const opt = String(args[0] || '').toLowerCase();
        if (!['on', 'off'].includes(opt)) {
            const cur = await getAntiDeleteSettings();
            return reply(`AntiDelete is currently *${cur.status ? 'on' : 'off'}*.\nUsage: antidelete on | off`);
        }
        await updateAntiDeleteSettings({ status: opt === 'on' });
        await reply(`✅ AntiDelete turned *${opt}*.`);
    }
);

mastermindcreat(
    {
        pattern: 'addsudo',
        category: 'Owner',
        desc: 'Grant sudo access to a user',
        react: '🛡️',
    },
    async ({ reply, isOwner, args, mentionedJid, quoted }) => {
        if (!isOwner) return reply('⛔ Only the primary bot owner can add sudo users.');
        const target = mentionedJid[0] || quoted?.sender || args[0];
        if (!target) return reply('Usage: addsudo <number|@mention>');
        const clean = String(target).replace(/@.+$/, '').replace(/[^0-9]/g, '');
        if (!clean || clean.length < 7) return reply('Please provide a valid phone number or mention a user.');
        const added = await addSudoNumber(clean);
        await reply(added ? `✅ Added *${clean}* as sudo user.` : `ℹ️ *${clean}* is already a sudo user.`);
    }
);

mastermindcreat(
    {
        pattern: 'delsudo',
        category: 'Owner',
        desc: 'Revoke sudo access from a user',
        react: '🗑️',
    },
    async ({ reply, isOwner, args, mentionedJid, quoted }) => {
        if (!isOwner) return reply('⛔ Only the primary bot owner can remove sudo users.');
        const target = mentionedJid[0] || quoted?.sender || args[0];
        if (!target) return reply('Usage: delsudo <number|@mention>');
        const clean = String(target).replace(/@.+$/, '').replace(/[^0-9]/g, '') || String(target).trim();
        const removed = await removeSudoNumber(clean);
        await reply(removed ? `✅ Removed *${clean}* from sudo users.` : `ℹ️ *${clean}* was not in sudo list.`);
    }
);

mastermindcreat(
    {
        pattern: 'listsudo',
        alias: ['sudo'],
        category: 'Owner',
        desc: 'List sudo users',
        react: '📜',
    },
    async ({ reply, isSuperUser }) => {
        if (!requireSuperUser(isSuperUser, reply)) return;
        const numbers = await getAllSudoNumbers();
        const usernames = await getAllSudoUsernames();
        const list = [...numbers, ...usernames.map((u) => `@${u}`)];
        await reply(list.length ? `🛡️ *Sudo Users*\n${list.map((u) => `• ${u}`).join('\n')}` : 'No sudo users added yet.');
    }
);
