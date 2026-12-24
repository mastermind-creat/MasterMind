const { mastermindcreat, commands } = require('../commandHandler');
const { runtime, formatBytes } = require('../lib/botFunctions');
const os = require('os');

mastermindcreat(
    {
        pattern: 'menu',
        alias: ['help', 'list', 'cmds'],
        category: 'General',
        desc: 'Show all available commands',
        react: '📋',
    },
    async ({ reply, prefix, settings, runtimeSeconds }) => {
        const grouped = {};
        for (const cmd of commands) {
            if (cmd.dontAddCommandList) continue;
            const cat = cmd.category || 'General';
            if (!grouped[cat]) grouped[cat] = [];
            grouped[cat].push(cmd);
        }

        const lines = [
            `╭━━〔 *${settings.botname || 'MastermindCreat'}* 〕━━╮`,
            `┃ Prefix : *${prefix || 'none'}*`,
            `┃ Mode   : *${settings.mode || 'public'}*`,
            `┃ Uptime : *${runtime(runtimeSeconds) || '0 seconds'}*`,
            `┃ Cmds   : *${commands.filter((c) => !c.dontAddCommandList).length}*`,
            `╰━━━━━━━━━━━━━━━━━━╯`,
            '',
        ];

        for (const [cat, list] of Object.entries(grouped).sort()) {
            lines.push(`┌── *${cat.toUpperCase()}*`);
            for (const cmd of list) {
                lines.push(`│ • ${prefix}${cmd.pattern}${cmd.desc ? ` — ${cmd.desc}` : ''}`);
            }
            lines.push('└──────────');
            lines.push('');
        }

        await reply(lines.join('\n').trim());
    }
);

mastermindcreat(
    {
        pattern: 'ping',
        alias: ['speed'],
        category: 'General',
        desc: 'Check bot response speed',
        react: '⚡',
    },
    async ({ reply, m }) => {
        const sentAt = Number(m?.messageTimestamp || 0) * 1000;
        const latency = sentAt > 0 ? Math.max(0, Date.now() - sentAt) : 0;
        await reply(`🏓 Pong!\nLatency: *${latency} ms*`);
    }
);

mastermindcreat(
    {
        pattern: 'alive',
        alias: ['uptime', 'runtime', 'status'],
        category: 'General',
        desc: 'Check if the bot is running',
        react: '✅',
    },
    async ({ reply, settings, runtimeSeconds }) => {
        const mem = process.memoryUsage();
        await reply(
            [
                `✅ *${settings.botname || 'MastermindCreat'}* is online!`,
                `• Mode: *${settings.mode || 'public'}*`,
                `• Uptime: *${runtime(runtimeSeconds) || '0 seconds'}*`,
                `• Memory: *${formatBytes(mem.rss)}* / *${formatBytes(os.totalmem())}*`,
                `• Platform: *${os.platform()} (${os.arch()})*`,
            ].join('\n')
        );
    }
);

mastermindcreat(
    {
        pattern: 'owner',
        alias: ['creator', 'dev'],
        category: 'General',
        desc: 'Show bot owner contact',
        react: '👑',
    },
    async ({ reply, settings, ownerNumber }) => {
        const cleanOwner = String(ownerNumber || '').replace(/[^0-9]/g, '');
        await reply(
            [
                `👑 *${settings.author || 'MastermindCreat'}*`,
                cleanOwner ? `• Number: wa.me/${cleanOwner}` : '• Number: not configured',
                `• Repo: ${settings.gurl || 'https://github.com/mastermind-creat/MasterBot'}`,
            ].join('\n')
        );
    }
);
