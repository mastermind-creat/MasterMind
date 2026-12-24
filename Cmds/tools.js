const { downloadMediaMessage } = require('@whiskeysockets/baileys');
const { Sticker, StickerTypes } = require('wa-sticker-formatter');
const { mastermindcreat } = require('../commandHandler');
const { monospace, eBase, dBase, eBinary, dBinary } = require('../lib/botFunctions');

mastermindcreat(
    {
        pattern: 'sticker',
        alias: ['s'],
        category: 'Tools',
        desc: 'Convert an image or short video to a sticker',
        react: '🎨',
    },
    async ({ sock, m, chatJid, quoted, reply, settings }) => {
        const mediaSource =
            quoted?.message?.imageMessage || quoted?.message?.videoMessage
                ? quoted.rawMessage
                : m?.message?.imageMessage || m?.message?.videoMessage
                    ? m
                    : null;

        if (!mediaSource) {
            return reply('Reply to or send an image/video with the sticker command.');
        }

        try {
            const buffer = await downloadMediaMessage(mediaSource, 'buffer', {});
            const sticker = new Sticker(buffer, {
                pack: settings.packname || 'MastermindCreat',
                author: settings.author || 'MastermindCreat',
                type: StickerTypes.FULL,
                quality: 60,
            });
            const stickerBuffer = await sticker.toBuffer();
            await sock.sendMessage(chatJid, { sticker: stickerBuffer }, { quoted: m });
        } catch (err) {
            await reply(`Failed to create sticker: ${err.message}`);
        }
    }
);

mastermindcreat(
    {
        pattern: 'say',
        alias: ['echo'],
        category: 'Tools',
        desc: 'Repeat text back',
        react: '💬',
    },
    async ({ reply, text }) => {
        if (!text) return reply('Usage: say <text>');
        await reply(String(text).slice(0, 1000));
    }
);

mastermindcreat(
    {
        pattern: 'fancy',
        category: 'Tools',
        desc: 'Convert text to stylized monospace',
        react: '✨',
    },
    async ({ reply, text }) => {
        if (!text) return reply('Usage: fancy <text>');
        await reply(monospace(String(text).toUpperCase().slice(0, 500)));
    }
);

mastermindcreat(
    {
        pattern: 'base64',
        alias: ['b64'],
        category: 'Tools',
        desc: 'Encode or decode Base64 (base64 enc|dec <text>)',
        react: '🔐',
    },
    async ({ reply, args }) => {
        const mode = String(args[0] || '').toLowerCase();
        const payload = args.slice(1).join(' ');
        if (!['enc', 'dec'].includes(mode) || !payload) {
            return reply('Usage: base64 enc|dec <text>');
        }
        const out = mode === 'enc' ? await eBase(payload) : await dBase(payload);
        await reply(String(out).slice(0, 1500));
    }
);

mastermindcreat(
    {
        pattern: 'binary',
        alias: ['bin'],
        category: 'Tools',
        desc: 'Encode or decode binary (binary enc|dec <text>)',
        react: '0️⃣',
    },
    async ({ reply, args }) => {
        const mode = String(args[0] || '').toLowerCase();
        const payload = args.slice(1).join(' ');
        if (!['enc', 'dec'].includes(mode) || !payload) {
            return reply('Usage: binary enc|dec <text>');
        }
        const out = mode === 'enc' ? await eBinary(payload) : await dBinary(payload);
        await reply(String(out).slice(0, 1500));
    }
);
