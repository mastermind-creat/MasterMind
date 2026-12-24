'use strict';

const fs = require('fs');
const path = require('path');
const pino = require('pino');
const {
    default: makeWASocket,
    useMultiFileAuthState,
    fetchLatestBaileysVersion,
    DisconnectReason,
    getContentType,
    jidNormalizedUser,
    Browsers,
} = require('@whiskeysockets/baileys');

const config = require('../settings');
const MastermindCreatLogger = require('../logger');
const { loadSession, keithStore } = require('./botFunctions');
const { commands, findCommand, loadCommands } = require('../commandHandler');

const { initSettingsDB, getSettings } = require('../database/settings');
const { initSudoDB, isSudo } = require('../database/sudo');
const { initNotesDB } = require('../database/notes');
const { initWarnDB, addWarn, clearUserWarns } = require('../database/warn');
const { initAntiLinkDB, getAntiLinkSettings, incrementWarnCount, resetWarnCount } = require('../database/antilink');
const { initAntiBadDB, getAntiBadSettings, getBadWords, containsBadWord } = require('../database/antibad');
const { initAntiCallDB, getAntiCallSettings } = require('../database/anticall');
const { initAntiDeleteDB, getAntiDeleteSettings } = require('../database/antidelete');
const { initAutoReadDB, getAutoReadSettings } = require('../database/autoread');
const { initAutoStatusDB, getAutoStatusSettings } = require('../database/autostatus');
const { initGroupEventsDB, getGroupEventsSettings } = require('../database/groupevents');
const { initPresenceDB } = require('../database/presence');
const { initAutoBioDB } = require('../database/autobio');

const sessionDir = path.join(__dirname, '..', 'session');
const credsPath = path.join(sessionDir, 'creds.json');

const startedAt = Date.now();
const messageStore = new keithStore();

const state = {
    status: 'standby', // standby | connecting | open | reconnecting | logged_out | error
    connected: false,
    lastDisconnectReason: null,
    pairingRequested: false,
    reconnectAttempts: 0,
    activeSock: null,
    dbInitialized: false,
    reconnectTimer: null,
};

function normalizeDigits(value) {
    return String(value || '').replace(/[^0-9]/g, '');
}

function getOwnerNumbers() {
    return String(process.env.OWNER_NUMBER || config.dev || '')
        .split(',')
        .map((n) => normalizeDigits(n))
        .filter(Boolean);
}

function extractMessageText(message) {
    if (!message) return '';
    const unwrapped =
        message.ephemeralMessage?.message ||
        message.viewOnceMessage?.message ||
        message.viewOnceMessageV2?.message ||
        message.documentWithCaptionMessage?.message ||
        message;
    const type = getContentType(unwrapped);
    if (!type) return '';
    const content = unwrapped[type];
    if (typeof content === 'string') return content;
    return (
        content?.text ||
        content?.caption ||
        content?.selectedButtonId ||
        content?.selectedDisplayText ||
        content?.singleSelectReply?.selectedRowId ||
        unwrapped.conversation ||
        ''
    );
}

function extractContextInfo(message) {
    if (!message) return null;
    const unwrapped =
        message.ephemeralMessage?.message ||
        message.viewOnceMessage?.message ||
        message.viewOnceMessageV2?.message ||
        message;
    const type = getContentType(unwrapped);
    if (!type) return null;
    return unwrapped[type]?.contextInfo || null;
}

function buildQuoted(contextInfo, chatJid) {
    if (!contextInfo?.quotedMessage) return null;
    const qMsg = contextInfo.quotedMessage;
    const participant = contextInfo.participant ? jidNormalizedUser(contextInfo.participant) : null;
    return {
        message: qMsg,
        sender: participant,
        text: extractMessageText(qMsg),
        rawMessage: {
            key: {
                remoteJid: chatJid,
                id: contextInfo.stanzaId,
                participant: contextInfo.participant,
            },
            message: qMsg,
        },
    };
}

function containsLink(text) {
    return /https?:\/\/|www\.|chat\.whatsapp\.com\/|wa\.me\//i.test(String(text || ''));
}

async function initDatabase() {
    if (state.dbInitialized) return;
    await Promise.all([
        initSettingsDB(),
        initSudoDB(),
        initNotesDB(),
        initWarnDB(),
        initAntiLinkDB(),
        initAntiBadDB(),
        initAntiCallDB(),
        initAntiDeleteDB(),
        initAutoReadDB(),
        initAutoStatusDB(),
        initGroupEventsDB(),
        initPresenceDB(),
        initAutoBioDB(),
    ]);
    state.dbInitialized = true;
}

function shouldAutoStart() {
    const enableFlag = String(process.env.ENABLE_BOT || '').toLowerCase() === 'true';
    const hasSessionEnv = Boolean(config.session && config.session.trim());
    const hasPairNumber = Boolean(normalizeDigits(process.env.PAIR_NUMBER));
    const hasCredsFile = fs.existsSync(credsPath);
    return enableFlag || hasSessionEnv || hasPairNumber || hasCredsFile;
}

async function getBotState() {
    let settings = {};
    try {
        settings = await getSettings();
    } catch (_) {
        settings = {
            botname: config.botBotname,
            mode: config.botMode,
            prefix: config.botPrefix,
        };
    }

    return {
        status: state.status,
        connected: state.connected,
        botname: settings.botname || config.botBotname,
        mode: settings.mode || config.botMode,
        prefix: settings.prefix !== undefined ? settings.prefix : config.botPrefix,
        uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
        commandCount: commands.length,
        sessionConfigured: Boolean(config.session) || fs.existsSync(credsPath),
        pairingConfigured: Boolean(normalizeDigits(process.env.PAIR_NUMBER)),
        lastDisconnectReason: state.lastDisconnectReason,
    };
}

async function handleStatusBroadcast(sock, msg) {
    try {
        const autoStatus = await getAutoStatusSettings();
        if (String(autoStatus.autoviewStatus).toLowerCase() === 'true') {
            await sock.readMessages([msg.key]);
        }
        if (String(autoStatus.autoLikeStatus).toLowerCase() === 'true' && msg.key.participant) {
            const emojis = String(autoStatus.statusLikeEmojis || '💚')
                .split(',')
                .map((e) => e.trim())
                .filter(Boolean);
            const emoji = emojis[Math.floor(Math.random() * emojis.length)] || '💚';
            await sock.sendMessage(
                'status@broadcast',
                { react: { key: msg.key, text: emoji } },
                { statusJidList: [msg.key.participant] }
            );
        }
    } catch (err) {
        MastermindCreatLogger.warning(`AutoStatus error: ${err.message}`);
    }
}

async function handleAntiDelete(sock, msg) {
    try {
        const protocol = msg.message?.protocolMessage;
        if (!protocol || protocol.type !== 0 || !protocol.key?.id) return false;
        const adSettings = await getAntiDeleteSettings();
        if (!adSettings?.status) return false;

        const targetJid = protocol.key.remoteJid || msg.key.remoteJid;
        const original = messageStore.loadMessage(targetJid, protocol.key.id);
        if (!original || !original.message) return false;

        const originalText = extractMessageText(original.message);
        if (!originalText) return false;

        const sender = original.key?.participant || original.key?.remoteJid || 'unknown';
        const notice = [
            adSettings.notification || '*MastermindCreat antiDelete*',
            `From: @${String(sender).split('@')[0]}`,
            `Message: ${originalText}`,
        ].join('\n');

        const destination = adSettings.sendToOwner && getOwnerNumbers()[0]
            ? `${getOwnerNumbers()[0]}@s.whatsapp.net`
            : targetJid;

        await sock.sendMessage(destination, {
            text: notice,
            mentions: sender.includes('@') ? [sender] : [],
        });
        return true;
    } catch (err) {
        MastermindCreatLogger.warning(`AntiDelete error: ${err.message}`);
        return false;
    }
}

async function handleGroupModeration(sock, msg, ctx) {
    if (!ctx.isGroup || ctx.isAdmin || ctx.isSuperUser) return false;

    // AntiLink
    const antiLink = await getAntiLinkSettings(ctx.chatJid);
    if (antiLink?.status === 'on' && containsLink(ctx.body)) {
        if (ctx.isBotAdmin) {
            await sock.sendMessage(ctx.chatJid, { delete: msg.key }).catch(() => {});
        }
        if (antiLink.action === 'remove' && ctx.isBotAdmin) {
            await sock.groupParticipantsUpdate(ctx.chatJid, [ctx.sender], 'remove').catch(() => {});
            await sock.sendMessage(ctx.chatJid, {
                text: `🔗 Link detected — @${ctx.sender.split('@')[0]} removed.`,
                mentions: [ctx.sender],
            });
        } else if (antiLink.action === 'warn') {
            const count = incrementWarnCount(ctx.chatJid, ctx.sender);
            const limit = Number(antiLink.warn_limit) || 3;
            await sock.sendMessage(ctx.chatJid, {
                text: `🔗 Links are not allowed here, @${ctx.sender.split('@')[0]} (${count}/${limit}).`,
                mentions: [ctx.sender],
            });
            if (count >= limit && ctx.isBotAdmin) {
                await sock.groupParticipantsUpdate(ctx.chatJid, [ctx.sender], 'remove').catch(() => {});
                resetWarnCount(ctx.chatJid, ctx.sender);
            }
        }
        return true;
    }

    // AntiBad
    const antiBad = await getAntiBadSettings(ctx.chatJid);
    if (antiBad?.status === 'on' && ctx.body) {
        const badWords = await getBadWords(ctx.chatJid);
        const matched = containsBadWord(ctx.body, badWords, antiBad.filter_type || 'normal');
        if (matched) {
            if (ctx.isBotAdmin) {
                await sock.sendMessage(ctx.chatJid, { delete: msg.key }).catch(() => {});
            }
            if (antiBad.action === 'warn') {
                const res = await addWarn(ctx.chatJid, ctx.sender, 'MastermindCreat AutoMod', 'Prohibited word');
                await sock.sendMessage(ctx.chatJid, {
                    text: `⚠️ Prohibited word detected, @${ctx.sender.split('@')[0]} (${res.warnCount}/${res.limit}).`,
                    mentions: [ctx.sender],
                });
                if (res.success && res.warnCount >= res.limit && ctx.isBotAdmin) {
                    await sock.groupParticipantsUpdate(ctx.chatJid, [ctx.sender], 'remove').catch(() => {});
                    await clearUserWarns(ctx.chatJid, ctx.sender);
                }
            } else if (antiBad.action === 'remove' && ctx.isBotAdmin) {
                await sock.groupParticipantsUpdate(ctx.chatJid, [ctx.sender], 'remove').catch(() => {});
            }
            return true;
        }
    }

    return false;
}

async function handleIncomingMessage(sock, msg) {
    if (!msg || !msg.message || !msg.key?.remoteJid) return;

    const chatJid = msg.key.remoteJid;
    if (chatJid === 'status@broadcast') {
        await handleStatusBroadcast(sock, msg);
        return;
    }

    if (await handleAntiDelete(sock, msg)) return;

    const isGroup = chatJid.endsWith('@g.us');
    const rawSender = isGroup ? (msg.key.participant || chatJid) : chatJid;
    const sender = jidNormalizedUser(rawSender);
    const senderDigits = normalizeDigits(sender.split('@')[0]);

    const botJid = sock.user?.id ? jidNormalizedUser(sock.user.id) : '';
    const ownerNumbers = getOwnerNumbers();
    const isOwner = Boolean(msg.key.fromMe) || (senderDigits && ownerNumbers.includes(senderDigits));
    const isSudoUser = isOwner ? true : await isSudo(sender);
    const isSuperUser = isOwner || isSudoUser;

    const body = extractMessageText(msg.message).trim();
    const contextInfo = extractContextInfo(msg.message);
    const quoted = buildQuoted(contextInfo, chatJid);
    const mentionedJid = Array.isArray(contextInfo?.mentionedJid)
        ? contextInfo.mentionedJid.map((j) => jidNormalizedUser(j))
        : [];

    // AutoRead
    try {
        const autoRead = await getAutoReadSettings();
        if (autoRead?.status) {
            const types = Array.isArray(autoRead.chatTypes) ? autoRead.chatTypes : ['private', 'group'];
            const allowed = isGroup ? types.includes('group') : types.includes('private');
            if (allowed) {
                await sock.readMessages([msg.key]);
            }
        }
    } catch (_) {}

    let groupMetadata = null;
    let isAdmin = false;
    let isBotAdmin = false;

    if (isGroup) {
        try {
            groupMetadata = await sock.groupMetadata(chatJid);
            const participants = groupMetadata?.participants || [];
            const senderEntry = participants.find((p) => jidNormalizedUser(p.id) === sender);
            const botEntry = botJid ? participants.find((p) => jidNormalizedUser(p.id) === botJid) : null;
            isAdmin = Boolean(senderEntry?.admin);
            isBotAdmin = Boolean(botEntry?.admin);
        } catch (_) {}
    }

    const moderated = await handleGroupModeration(sock, msg, {
        isGroup,
        isAdmin,
        isBotAdmin,
        isSuperUser,
        chatJid,
        sender,
        body,
    });
    if (moderated) return;

    const currentSettings = await getSettings();
    const prefix = currentSettings.prefix !== undefined ? String(currentSettings.prefix) : config.botPrefix;
    const mode = String(currentSettings.mode || config.botMode).toLowerCase();

    if (!body) return;
    if (prefix && !body.startsWith(prefix)) return;

    const withoutPrefix = prefix ? body.slice(prefix.length).trim() : body;
    if (!withoutPrefix) return;

    const parts = withoutPrefix.split(/\s+/);
    const cmdName = (parts.shift() || '').toLowerCase();
    const args = parts;
    const text = args.join(' ');

    const cmd = findCommand(cmdName);
    if (!cmd) return;

    if (mode === 'private' && !isSuperUser) return;

    const reply = (content) =>
        sock.sendMessage(
            chatJid,
            typeof content === 'string' ? { text: content } : content,
            { quoted: msg }
        );

    const react = (emoji) =>
        sock.sendMessage(chatJid, { react: { text: emoji, key: msg.key } }).catch(() => {});

    try {
        await react(cmd.react || '✅');
        await cmd.function({
            sock,
            m: msg,
            chatJid,
            sender,
            args,
            text,
            body,
            prefix,
            isGroup,
            isOwner,
            isSudo: isSudoUser,
            isSuperUser,
            isAdmin,
            isBotAdmin,
            groupMetadata,
            quoted,
            mentionedJid,
            settings: currentSettings,
            ownerNumber: ownerNumbers[0] || '',
            runtimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
            reply,
            react,
        });
    } catch (err) {
        MastermindCreatLogger.error(`Command "${cmd.pattern}" failed`, err);
        await reply(`❌ Command error: ${err.message}`);
    }
}

async function handleGroupParticipants(sock, update) {
    try {
        const { id: groupJid, participants, action } = update || {};
        if (!groupJid || !Array.isArray(participants) || !participants.length) return;
        const geSettings = await getGroupEventsSettings(groupJid);
        if (!geSettings?.enabled) return;

        const metadata = await sock.groupMetadata(groupJid).catch(() => null);
        const groupName = metadata?.subject || geSettings.groupName || 'Group';
        const count = metadata?.participants?.length || 0;
        const desc = metadata?.desc || 'No description';
        const time = new Date().toLocaleTimeString('en-US', { hour12: true });

        for (const userJid of participants) {
            const tag = `@${String(userJid).split('@')[0]}`;
            let template = null;
            if (action === 'add') template = geSettings.welcomeMessage;
            if (action === 'remove') template = geSettings.goodbyeMessage;
            if (!template) continue;

            const message = template
                .replace(/@user/g, tag)
                .replace(/\{group\}/g, groupName)
                .replace(/\{count\}/g, String(count))
                .replace(/\{time\}/g, time)
                .replace(/\{desc\}/g, desc);

            await sock.sendMessage(groupJid, { text: message, mentions: [userJid] });
        }
    } catch (err) {
        MastermindCreatLogger.warning(`GroupEvent error: ${err.message}`);
    }
}

async function handleCalls(sock, calls) {
    try {
        const antiCall = await getAntiCallSettings();
        if (!antiCall?.status) return;
        for (const call of calls || []) {
            if (call.status !== 'offer') continue;
            if (typeof sock.rejectCall === 'function') {
                await sock.rejectCall(call.id, call.from).catch(() => {});
            }
            if (antiCall.message && call.from) {
                await sock.sendMessage(call.from, { text: antiCall.message }).catch(() => {});
            }
            if (antiCall.action === 'block' && typeof sock.updateBlockStatus === 'function' && call.from) {
                await sock.updateBlockStatus(call.from, 'block').catch(() => {});
            }
        }
    } catch (err) {
        MastermindCreatLogger.warning(`AntiCall error: ${err.message}`);
    }
}

function scheduleReconnect() {
    if (state.reconnectTimer) return;
    state.reconnectAttempts += 1;
    const delayMs = Math.min(30000, 2000 * Math.pow(1.5, Math.min(state.reconnectAttempts, 6)));
    state.status = 'reconnecting';
    MastermindCreatLogger.warning(`Reconnecting to WhatsApp in ${Math.round(delayMs / 1000)}s...`);
    state.reconnectTimer = setTimeout(() => {
        state.reconnectTimer = null;
        startBot().catch((err) => MastermindCreatLogger.error('Reconnect failed', err));
    }, delayMs);
}

async function startBot() {
    await initDatabase();
    const loadedFiles = loadCommands();
    MastermindCreatLogger.info(`Loaded ${commands.length} commands from ${loadedFiles.length} local plugin file(s).`);

    if (config.session && config.session.trim() && !fs.existsSync(credsPath)) {
        try {
            await loadSession();
            MastermindCreatLogger.success('Session credentials restored from SESSION environment variable.');
        } catch (err) {
            state.status = 'error';
            state.lastDisconnectReason = err.message;
            MastermindCreatLogger.error('Failed to load SESSION environment variable', err);
            return null;
        }
    }

    fs.mkdirSync(sessionDir, { recursive: true });
    state.status = 'connecting';

    const { state: authState, saveCreds } = await useMultiFileAuthState(sessionDir);
    let waVersion;
    try {
        const latest = await fetchLatestBaileysVersion();
        waVersion = latest.version;
    } catch (_) {
        waVersion = undefined;
    }

    const pairNumber = normalizeDigits(process.env.PAIR_NUMBER);
    const usePairingCode = Boolean(pairNumber && !authState.creds.registered);

    const sock = makeWASocket({
        version: waVersion,
        auth: authState,
        logger: pino({ level: 'silent' }),
        printQRInTerminal: !usePairingCode,
        browser: Browsers.ubuntu('MastermindCreat'),
        markOnlineOnConnect: false,
        syncFullHistory: false,
    });

    state.activeSock = sock;
    messageStore.bind(sock.ev);
    MastermindCreatLogger.setClientInstance(sock);

    if (usePairingCode && !state.pairingRequested && typeof sock.requestPairingCode === 'function') {
        state.pairingRequested = true;
        setTimeout(async () => {
            try {
                const code = await sock.requestPairingCode(pairNumber);
                MastermindCreatLogger.info(`WhatsApp Pairing Code: ${code}`);
            } catch (err) {
                state.pairingRequested = false;
                MastermindCreatLogger.error('Failed to request pairing code', err);
            }
        }, 3000);
    }

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect } = update || {};
        if (connection === 'open') {
            state.status = 'open';
            state.connected = true;
            state.reconnectAttempts = 0;
            state.lastDisconnectReason = null;
            MastermindCreatLogger.success('Connected to WhatsApp successfully!');
        } else if (connection === 'close') {
            state.connected = false;
            const statusCode = lastDisconnect?.error?.output?.statusCode;
            state.lastDisconnectReason = statusCode || 'closed';
            if (statusCode === DisconnectReason.loggedOut) {
                state.status = 'logged_out';
                MastermindCreatLogger.warning('Logged out from WhatsApp. Delete session/ and re-pair to reconnect.');
            } else {
                scheduleReconnect();
            }
        }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (type !== 'notify' && type !== 'append') return;
        for (const msg of messages || []) {
            await handleIncomingMessage(sock, msg);
        }
    });

    sock.ev.on('group-participants.update', async (update) => {
        await handleGroupParticipants(sock, update);
    });

    sock.ev.on('call', async (calls) => {
        await handleCalls(sock, calls);
    });

    return sock;
}

module.exports = {
    startBot,
    initDatabase,
    getBotState,
    shouldAutoStart,
};
