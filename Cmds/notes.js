const { mastermindcreat } = require('../commandHandler');
const { addNote, getNotes, removeNote, clearNotes } = require('../database/notes');

mastermindcreat(
    {
        pattern: 'addnote',
        alias: ['note'],
        category: 'Notes',
        desc: 'Save a note (title | content)',
        react: '📝',
    },
    async ({ reply, isSuperUser, text }) => {
        if (!isSuperUser) return reply('⛔ Only owner/sudo users can manage notes.');
        const raw = String(text || '').trim();
        if (!raw) return reply('Usage: addnote Title | Content');
        const [titlePart, ...rest] = raw.split('|');
        const title = titlePart.trim().slice(0, 80);
        const content = rest.join('|').trim().slice(0, 1000) || title;
        if (!title) return reply('Please provide a note title.');
        const note = await addNote(title, content);
        await reply(`✅ Saved note #${note.id}: *${note.title}*`);
    }
);

mastermindcreat(
    {
        pattern: 'notes',
        alias: ['listnotes'],
        category: 'Notes',
        desc: 'List all saved notes',
        react: '📒',
    },
    async ({ reply, isSuperUser }) => {
        if (!isSuperUser) return reply('⛔ Only owner/sudo users can view notes.');
        const notes = await getNotes();
        if (!notes.length) return reply('No saved notes yet.');
        const text = notes.map((n) => `*#${n.id} — ${n.title}*\n${n.content}`).join('\n\n');
        await reply(text);
    }
);

mastermindcreat(
    {
        pattern: 'delnote',
        category: 'Notes',
        desc: 'Delete a note by ID',
        react: '🗑️',
    },
    async ({ reply, isSuperUser, args }) => {
        if (!isSuperUser) return reply('⛔ Only owner/sudo users can delete notes.');
        const id = Number(args[0]);
        if (!Number.isInteger(id) || id <= 0) return reply('Usage: delnote <id>');
        const deleted = await removeNote(id);
        await reply(deleted ? `✅ Deleted note #${id}.` : `Note #${id} not found.`);
    }
);

mastermindcreat(
    {
        pattern: 'clearnotes',
        category: 'Notes',
        desc: 'Delete all saved notes',
        react: '🧹',
    },
    async ({ reply, isSuperUser }) => {
        if (!isSuperUser) return reply('⛔ Only owner/sudo users can clear notes.');
        await clearNotes();
        await reply('🧹 All notes cleared.');
    }
);
