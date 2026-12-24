const fs = require('fs');
const path = require('path');

const commands = [];

const evt = {
    events: {},
    on(event, callback) {
        if (!this.events[event]) {
            this.events[event] = [];
        }
        this.events[event].push(callback);
    },
    emit(event, data) {
        if (this.events[event]) {
            this.events[event].forEach((callback) => callback(data));
        }
    },
};

const randomEmojis = [
    "😊", "😎", "🔥", "⭐", "💫", "✨", "🌟", "💥", "🚀", "🎯",
    "💯", "❤️", "💕", "💖", "💝", "🎉", "🎊", "🏆", "👑", "💎",
    "📌", "📍", "🛎️", "🔔", "🎵", "🎶", "📢", "🔊", "👀", "👁️",
    "🧠", "💡", "🔋", "🔌", "💻", "📱", "⌚", "📷", "🎥", "📹",
    "☀️", "🌙", "🌈", "☁️", "⚡", "💧", "🌊", "🎮", "👾", "🕹️"
];

function getRandomEmoji() {
    return randomEmojis[Math.floor(Math.random() * randomEmojis.length)];
}

function keith(obj, functions) {
    const infoComs = { ...obj };

    if (!infoComs.category) infoComs.category = "General";
    if (!infoComs.react) infoComs.react = getRandomEmoji();
    if (!infoComs.dontAddCommandList) infoComs.dontAddCommandList = false;
    if (!Array.isArray(infoComs.alias)) infoComs.alias = [];

    infoComs.function = functions;

    const stack = new Error().stack || '';
    const stackLine = stack.split('\n')[2] || '';
    const match = stackLine.match(/\((.*):\d+:\d+\)/) || stackLine.match(/at\s+(.*):\d+:\d+/);
    infoComs.filename = match ? match[1] : 'unknown';

    const existingIdx = commands.findIndex(
        (c) => c.pattern && infoComs.pattern && c.pattern.toLowerCase() === infoComs.pattern.toLowerCase()
    );
    if (existingIdx !== -1) {
        commands[existingIdx] = infoComs;
    } else {
        commands.push(infoComs);
    }
    return infoComs;
}

const mastermindcreat = keith;

function findCommand(name) {
    if (!name) return null;
    const target = String(name).toLowerCase();
    return (
        commands.find(
            (c) =>
                (c.pattern && c.pattern.toLowerCase() === target) ||
                (Array.isArray(c.alias) && c.alias.some((a) => String(a).toLowerCase() === target))
        ) || null
    );
}

function loadCommands(cmdsDir = path.join(__dirname, 'Cmds')) {
    const baseDir = path.resolve(cmdsDir);
    if (!fs.existsSync(baseDir)) {
        return [];
    }

    commands.length = 0;
    const entries = fs.readdirSync(baseDir).filter((file) => file.endsWith('.js')).sort();
    const loaded = [];

    for (const file of entries) {
        const resolved = path.resolve(baseDir, file);
        if (!resolved.startsWith(baseDir + path.sep)) {
            continue;
        }
        delete require.cache[resolved];
        require(resolved);
        loaded.push(file);
    }
    return loaded;
}

evt.commands = commands;

module.exports = {
    keith,
    mastermindcreat,
    commands,
    evt,
    getRandomEmoji,
    findCommand,
    loadCommands,
};
