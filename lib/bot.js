'use strict';

const fs = require('fs');
const path = require('path');
const pino = require('pino');
const QRCode = require('qrcode');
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
const { initPresenceDB, getPresenceSettings } = require('../database/presence');
const { initAutoBioDB, getAutoBioSettings } = require('../database/autobio');
const {
    initAntiSpamDB,
    getAntiSpamSettings,
    addUserMessage,
    getUserMessageCount,
    incrementSpamWarnCount,
    resetSpamWarnCount,
} = require('../database/antispam');
const {
    initAntiTagDB,
    getAntiTagSettings,
    incrementTagWarnCount,
    resetTagWarnCount,
} = require('../database/antitag');
const {
    initAntiStickerDB,
    getAntiStickerSettings,
    incrementStickerWarnCount,
    resetStickerWarnCount,
} = require('../database/antisticker');
const {
    initAntiBotDB,
    getAntiBotSettings,
    incrementBotWarnCount,
    resetBotWarnCount,
} = require('../database/antibots');
const {
    initAntiStatusMentionDB,
    getAntiStatusMentionSettings,
    incrementStatusWarnCount,
    resetStatusWarnCount,
} = require('../database/antistatusmention');
const {
    initAntiStatusPostDB,
    getAntiStatusPostSettings,
    incrementStatusPostWarnCount,
    resetStatusPostWarnCount,
} = require('../database/antistatuspost');
const {
    initAutoBlockDB,
    getAutoBlockSettings,
    getTriggerWords,
    containsTriggerWord,
    incrementBlockWarnCount,
    resetBlockWarnCount,
} = require('../database/autoblock');
const { initGreetDB, getGreetSettings, repliedContacts } = require('../database/greet');
const {
    DEFAULT_SESSION,
    initStickerCmdDB,
    getStickerHash,
    getStickerCommand,
    incrementStickerUsage,
} = require('../database/stickercmd');
const { initGptDB } = require('../database/gpt');
const {
    initChatbotDB,
    getChatbotSettings,
    getConversationHistory: getChatbotHistory,
    saveConversation: saveChatbotConversation,
} = require('../database/chatbot');
const { generateChatReply, isGeminiConfigured } = require('./gemini');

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
    autoBioTimer: null,
    qrDataUrl: null,
    pairingCode: null,
    manualPairNumber: '',
    groupsCache: { fetchedAt: 0, list: [] },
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
        initAntiSpamDB(),
        initAntiTagDB(),
        initAntiStickerDB(),
        initAntiBotDB(),
        initAntiStatusMentionDB(),
        initAntiStatusPostDB(),
        initAutoBlockDB(),
        initGreetDB(),
        initStickerCmdDB(),
        initGptDB(),
        initChatbotDB(),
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
        dbMode: config.dbMode || 'memory',
        aiConfigured: isGeminiConfigured(),
        lastDisconnectReason: state.lastDisconnectReason,
    };
}

async function getActiveGroups() {
    if (!state.connected || !state.activeSock || typeof state.activeSock.groupFetchAllParticipating !== 'function') {
        return [];
    }
    if (Date.now() - state.groupsCache.fetchedAt < 30000) {
        return state.groupsCache.list;
    }
    try {
        const groups = await state.activeSock.groupFetchAllParticipating();
        const list = Object.values(groups || {}).map((g) => ({
            id: g.id,
            subject: g.subject || 'Unnamed Group',
            memberCount: Array.isArray(g.participants) ? g.participants.length : 0,
        }));
        state.groupsCache = { fetchedAt: Date.now(), list };
        return list;
    } catch (_) {
        return state.groupsCache.list;
    }
}

async function getDashboardOverview() {
    const botState = await getBotState();
    const [settings, autoRead, antiCall, antiDelete, autoStatus, groups] = await Promise.all([
        getSettings(),
        getAutoReadSettings(),
        getAntiCallSettings(),
        getAntiDeleteSettings(),
        getAutoStatusSettings(),
        getActiveGroups(),
    ]);

    const commandList = commands
        .filter((c) => !c.dontAddCommandList)
        .map((c) => ({
            pattern: c.pattern,
            alias: c.alias || [],
            category: c.category || 'General',
            desc: c.desc || '',
        }));

    return {
        ...botState,
        qrDataUrl: state.connected ? null : state.qrDataUrl,
        pairingCode: state.connected ? null : state.pairingCode,
        settings: {
            botname: settings.botname || config.botBotname,
            mode: settings.mode || config.botMode,
            prefix: settings.prefix !== undefined ? settings.prefix : config.botPrefix,
            autoread: Boolean(autoRead?.status),
            anticall: Boolean(antiCall?.status),
            antidelete: Boolean(antiDelete?.status),
            autostatusView: String(autoStatus?.autoviewStatus).toLowerCase() === 'true',
            autostatusLike: String(autoStatus?.autoLikeStatus).toLowerCase() === 'true',
        },
        groups,
        commands: commandList,
    };
}

async function connectFromDashboard(pairNumber = '') {
    const cleanPair = normalizeDigits(pairNumber);
    if (cleanPair && (cleanPair.length < 7 || cleanPair.length > 16)) {
        throw new Error('Phone number must contain 7 to 16 digits including country code.');
    }
    state.manualPairNumber = cleanPair;
    state.pairingRequested = false;
    state.pairingCode = null;
    if (state.connected) {
        return getBotState();
    }
    if (state.activeSock && typeof state.activeSock.end === 'function') {
        try {
            state.activeSock.end(undefined);
        } catch (_) {}
        state.activeSock = null;
    }
    state.reconnectAttempts = 0;
    startBot().catch((err) => MastermindCreatLogger.error('Dashboard connect failed', err));
    return getBotState();
}

async function handleChatbotAutoReply(sock, msg, ctx) {
    if (!ctx.body || !isGeminiConfigured()) return false;
    if (msg.key?.fromMe) return false;
    try {
        const chatType = ctx.isGroup ? 'group' : 'private';
        const chatName = ctx.isGroup ? (ctx.groupMetadata?.subject || 'Group') : 'Private Chat';
        const cbSettings = await getChatbotSettings(ctx.chatJid, chatName, chatType);
        if (!cbSettings || cbSettings.status !== 'on') return false;

        const botJid = sock.user?.id ? jidNormalizedUser(sock.user.id) : '';
        const isMentioned = Boolean(botJid && ctx.mentionedJid.includes(botJid));
        const isReplyToBot = Boolean(botJid && ctx.quoted?.sender === botJid);

        const trigger = cbSettings.trigger || (ctx.isGroup ? 'mention' : 'dm');
        const shouldReply = ctx.isGroup
            ? trigger === 'all' || isMentioned || isReplyToBot
            : trigger === 'dm' || trigger === 'all';
        if (!shouldReply) return false;

        const cleanPrompt = ctx.body.replace(/@\d+/g, '').trim();
        if (!cleanPrompt) return false;

        const historyNewestFirst = await getChatbotHistory(ctx.chatJid, 6);
        const history = [...historyNewestFirst].reverse();
        const answer = await generateChatReply(cleanPrompt, history);
        await saveChatbotConversation(ctx.chatJid, ctx.sender, cleanPrompt, answer, 'text', null);
        await sock.sendMessage(ctx.chatJid, { text: answer.slice(0, 4000) }, { quoted: msg });
        return true;
    } catch (err) {
        MastermindCreatLogger.warning(`Chatbot auto-reply error: ${err.message}`);
        return false;
    }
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

async function applyModerationAction(sock, msg, ctx, { label, action, warnLimit, incWarn, resetWarn }) {
    if (ctx.isBotAdmin) {
        await sock.sendMessage(ctx.chatJid, { delete: msg.key }).catch(() => {});
    }
    const normalized = action === 'kick' ? 'remove' : action;
    if (normalized === 'remove' && ctx.isBotAdmin) {
        await sock.groupParticipantsUpdate(ctx.chatJid, [ctx.sender], 'remove').catch(() => {});
        await sock.sendMessage(ctx.chatJid, {
            text: `${label} — @${ctx.sender.split('@')[0]} removed.`,
            mentions: [ctx.sender],
        });
    } else if (normalized === 'warn') {
        const count = incWarn(ctx.chatJid, ctx.sender);
        const limit = Number(warnLimit) || 3;
        await sock.sendMessage(ctx.chatJid, {
            text: `${label} — @${ctx.sender.split('@')[0]} (${count}/${limit}).`,
            mentions: [ctx.sender],
        });
        if (count >= limit && ctx.isBotAdmin) {
            await sock.groupParticipantsUpdate(ctx.chatJid, [ctx.sender], 'remove').catch(() => {});
            resetWarn(ctx.chatJid, ctx.sender);
        }
    }
    return true;
}

function isLikelyBotMessage(msg) {
    const id = String(msg?.key?.id || '');
    return id.startsWith('BAE5') || id.startsWith('3EB0') || id.startsWith('B24E');
}

function hasStatusMention(msg) {
    const raw = msg?.message || {};
    return Boolean(raw.groupStatusMentionMessage || raw.statusMentionMessage);
}

function hasStatusRepost(msg, contextInfo) {
    const remote = String(contextInfo?.remoteJid || '');
    return Boolean(remote === 'status@broadcast' || msg?.message?.protocolMessage?.type === 14);
}

async function handleGroupModeration(sock, msg, ctx) {
    if (!ctx.isGroup || ctx.isAdmin || ctx.isSuperUser) return false;

    // AntiBot
    const antiBot = await getAntiBotSettings(ctx.chatJid);
    if (antiBot?.status === 'on' && isLikelyBotMessage(msg)) {
        return applyModerationAction(sock, msg, ctx, {
            label: '🤖 Bot activity detected',
            action: antiBot.action,
            warnLimit: antiBot.warn_limit,
            incWarn: incrementBotWarnCount,
            resetWarn: resetBotWarnCount,
        });
    }

    // AntiStatusMention
    const antiStatusMention = await getAntiStatusMentionSettings(ctx.chatJid);
    if (antiStatusMention?.status === 'on' && hasStatusMention(msg)) {
        return applyModerationAction(sock, msg, ctx, {
            label: '📵 Status mention not allowed',
            action: antiStatusMention.action,
            warnLimit: antiStatusMention.warn_limit,
            incWarn: incrementStatusWarnCount,
            resetWarn: resetStatusWarnCount,
        });
    }

    // AntiStatusPost
    const antiStatusPost = await getAntiStatusPostSettings(ctx.chatJid);
    if (antiStatusPost?.status === 'on' && hasStatusRepost(msg, ctx.contextInfo)) {
        return applyModerationAction(sock, msg, ctx, {
            label: '🚧 Status repost not allowed',
            action: antiStatusPost.action,
            warnLimit: antiStatusPost.warn_limit,
            incWarn: incrementStatusPostWarnCount,
            resetWarn: resetStatusPostWarnCount,
        });
    }

    // AntiSticker
    const antiSticker = await getAntiStickerSettings(ctx.chatJid);
    if (antiSticker?.status === 'on' && msg.message?.stickerMessage) {
        return applyModerationAction(sock, msg, ctx, {
            label: '🛑 Stickers are disabled here',
            action: antiSticker.action,
            warnLimit: antiSticker.warn_limit,
            incWarn: incrementStickerWarnCount,
            resetWarn: resetStickerWarnCount,
        });
    }

    // AntiTag
    const antiTag = await getAntiTagSettings(ctx.chatJid);
    if (antiTag?.status === 'on' && ctx.mentionedJid.length > (Number(antiTag.allowed_mentions) || 0)) {
        return applyModerationAction(sock, msg, ctx, {
            label: '🚫 Mass mentions are not allowed',
            action: antiTag.action,
            warnLimit: antiTag.warn_limit,
            incWarn: incrementTagWarnCount,
            resetWarn: resetTagWarnCount,
        });
    }

    // AntiSpam
    const antiSpam = await getAntiSpamSettings(ctx.chatJid);
    if (antiSpam?.status === 'on') {
        addUserMessage(ctx.chatJid, ctx.sender);
        const recent = getUserMessageCount(ctx.chatJid, ctx.sender, Number(antiSpam.time_window) || 5);
        if (recent > (Number(antiSpam.message_limit) || 5)) {
            return applyModerationAction(sock, msg, ctx, {
                label: '🛡️ Spam detected — slow down',
                action: antiSpam.action,
                warnLimit: antiSpam.warn_limit,
                incWarn: incrementSpamWarnCount,
                resetWarn: resetSpamWarnCount,
            });
        }
    }

    // AntiLink
    const antiLink = await getAntiLinkSettings(ctx.chatJid);
    if (antiLink?.status === 'on' && containsLink(ctx.body)) {
        return applyModerationAction(sock, msg, ctx, {
            label: '🔗 Links are not allowed here',
            action: antiLink.action,
            warnLimit: antiLink.warn_limit,
            incWarn: incrementWarnCount,
            resetWarn: resetWarnCount,
        });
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

async function handlePrivateAutomation(sock, msg, ctx) {
    if (ctx.isGroup || ctx.isSuperUser) return false;

    // AutoBlock
    const abSettings = await getAutoBlockSettings();
    if (abSettings?.status === 'on' && ctx.body) {
        const triggers = (await getTriggerWords()).map((w) => w.word);
        if (containsTriggerWord(ctx.body, triggers)) {
            if (abSettings.action === 'block') {
                if (abSettings.block_message) {
                    await sock.sendMessage(ctx.chatJid, { text: abSettings.block_message }).catch(() => {});
                }
                if (typeof sock.updateBlockStatus === 'function') {
                    await sock.updateBlockStatus(ctx.sender, 'block').catch(() => {});
                }
                return true;
            }
            if (abSettings.action === 'warn') {
                const count = incrementBlockWarnCount(ctx.sender);
                const limit = Number(abSettings.warn_limit) || 3;
                await sock.sendMessage(ctx.chatJid, {
                    text: `⚠️ Prohibited content warning (${count}/${limit}).`,
                }).catch(() => {});
                if (count >= limit && typeof sock.updateBlockStatus === 'function') {
                    await sock.updateBlockStatus(ctx.sender, 'block').catch(() => {});
                    resetBlockWarnCount(ctx.sender);
                }
                return true;
            }
            return true;
        }
    }

    // Auto-Greet first-time DM
    const greetSettings = await getGreetSettings();
    if (greetSettings?.enabled && !repliedContacts.has(ctx.sender)) {
        repliedContacts.add(ctx.sender);
        const tag = `@${ctx.sender.split('@')[0]}`;
        const text = String(greetSettings.message || 'Hello @user 👋').replace(/@user/g, tag);
        await sock.sendMessage(ctx.chatJid, { text, mentions: [ctx.sender] }, { quoted: msg }).catch(() => {});
    }

    return false;
}

async function applyAutoPresence(sock, chatJid, isGroup) {
    try {
        const settings = await getPresenceSettings();
        const mode = isGroup ? settings?.groupChat : settings?.privateChat;
        const mapping = {
            online: 'available',
            typing: 'composing',
            recording: 'recording',
        };
        const waPresence = mapping[mode];
        if (waPresence && typeof sock.sendPresenceUpdate === 'function') {
            await sock.sendPresenceUpdate(waPresence, chatJid).catch(() => {});
        }
    } catch (_) {}
}

async function updateAutoBioNow(sock) {
    try {
        if (!sock || typeof sock.updateProfileStatus !== 'function') return;
        const bio = await getAutoBioSettings();
        if (bio?.status !== 'on' || !bio.message) return;
        await sock.updateProfileStatus(String(bio.message).slice(0, 139)).catch(() => {});
    } catch (_) {}
}

function startAutoBioLoop(sock) {
    if (state.autoBioTimer) clearInterval(state.autoBioTimer);
    updateAutoBioNow(sock);
    state.autoBioTimer = setInterval(() => {
        if (state.connected && state.activeSock) {
            updateAutoBioNow(state.activeSock);
        }
    }, 5 * 60 * 1000);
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

    await applyAutoPresence(sock, chatJid, isGroup);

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
        mentionedJid,
        contextInfo,
    });
    if (moderated) return;

    const dmHandled = await handlePrivateAutomation(sock, msg, {
        isGroup,
        isSuperUser,
        chatJid,
        sender,
        body,
    });
    if (dmHandled) return;

    const currentSettings = await getSettings();
    const prefix = currentSettings.prefix !== undefined ? String(currentSettings.prefix) : config.botPrefix;
    const mode = String(currentSettings.mode || config.botMode).toLowerCase();

    // Check sticker-to-command binding first
    let commandLine = null;
    if (msg.message?.stickerMessage) {
        const hash = getStickerHash(msg.message.stickerMessage);
        const entry = hash ? await getStickerCommand(DEFAULT_SESSION, hash) : null;
        if (entry?.command) {
            await incrementStickerUsage(DEFAULT_SESSION, hash);
            commandLine = entry.command.replace(/^[.!/]+/, '');
        }
    }

    if (!commandLine) {
        if (!body) return;
        if (prefix && !body.startsWith(prefix)) {
            await handleChatbotAutoReply(sock, msg, {
                isGroup,
                chatJid,
                sender,
                body,
                groupMetadata,
                mentionedJid,
                quoted,
            });
            return;
        }
        commandLine = prefix ? body.slice(prefix.length).trim() : body;
    }

    if (!commandLine) return;

    const parts = commandLine.split(/\s+/);
    const cmdName = (parts.shift() || '').toLowerCase();
    const args = parts;
    const text = args.join(' ');

    const cmd = findCommand(cmdName);
    if (!cmd) {
        await handleChatbotAutoReply(sock, msg, {
            isGroup,
            chatJid,
            sender,
            body,
            groupMetadata,
            mentionedJid,
            quoted,
        });
        return;
    }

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
            updateAutoBioNow: () => updateAutoBioNow(sock),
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

    const pairNumber = state.manualPairNumber || normalizeDigits(process.env.PAIR_NUMBER);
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
                state.pairingCode = code;
                MastermindCreatLogger.info(`WhatsApp Pairing Code: ${code}`);
            } catch (err) {
                state.pairingRequested = false;
                MastermindCreatLogger.error('Failed to request pairing code', err);
            }
        }, 3000);
    }

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update || {};
        if (qr && !usePairingCode) {
            try {
                state.qrDataUrl = await QRCode.toDataURL(qr, { width: 280, margin: 2 });
            } catch (_) {}
        }
        if (connection === 'open') {
            state.status = 'open';
            state.connected = true;
            state.qrDataUrl = null;
            state.pairingCode = null;
            state.reconnectAttempts = 0;
            state.lastDisconnectReason = null;
            MastermindCreatLogger.success('Connected to WhatsApp successfully!');
            startAutoBioLoop(sock);
        } else if (connection === 'close') {
            state.connected = false;
            const statusCode = lastDisconnect?.error?.output?.statusCode;
            state.lastDisconnectReason = statusCode || 'closed';
            if (statusCode === DisconnectReason.loggedOut) {
                state.status = 'logged_out';
                state.qrDataUrl = null;
                state.pairingCode = null;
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
    getDashboardOverview,
    connectFromDashboard,
    shouldAutoStart,
};
