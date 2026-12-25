const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const PDFDocument = require('pdfkit');
const Jimp = require('jimp');
const QrCode = require('qrcode-reader');
const ffmpeg = require('fluent-ffmpeg');
const ffmpegPath = require('ffmpeg-static');
const { downloadMediaMessage } = require('@whiskeysockets/baileys');

const { mastermindcreat } = require('../commandHandler');
const { getNotes } = require('../database/notes');

if (ffmpegPath) {
    ffmpeg.setFfmpegPath(ffmpegPath);
}

const MAX_MEDIA_BYTES = 20 * 1024 * 1024; // 20 MB cap

async function runWithTempFiles(inputBuffer, outputExt, runFfmpeg) {
    const id = crypto.randomBytes(8).toString('hex');
    const tmpDir = os.tmpdir();
    const inputPath = path.join(tmpDir, `mc_in_${id}.tmp`);
    const outputPath = path.join(tmpDir, `mc_out_${id}.${outputExt}`);
    try {
        await fs.promises.writeFile(inputPath, inputBuffer);
        await runFfmpeg(inputPath, outputPath);
        return await fs.promises.readFile(outputPath);
    } finally {
        await fs.promises.unlink(inputPath).catch(() => {});
        await fs.promises.unlink(outputPath).catch(() => {});
    }
}

function getMediaTarget(m, quoted, kinds) {
    for (const kind of kinds) {
        if (quoted?.message?.[kind]) return { source: quoted.rawMessage, kind };
        if (m?.message?.[kind]) return { source: m, kind };
    }
    return null;
}

async function safeDownload(source) {
    const buf = await downloadMediaMessage(source, 'buffer', {});
    if (!buf || !buf.length) throw new Error('Empty media payload.');
    if (buf.length > MAX_MEDIA_BYTES) {
        throw new Error('Media file is too large (max 20 MB).');
    }
    return buf;
}

function createTextPdfBuffer(title, bodyText) {
    return new Promise((resolve, reject) => {
        const doc = new PDFDocument({ margin: 50 });
        const chunks = [];
        doc.on('data', (chunk) => chunks.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        if (title) {
            doc.fontSize(18).text(String(title).slice(0, 120), { align: 'left' });
            doc.moveDown(0.75);
        }
        doc.fontSize(11).text(String(bodyText || '').slice(0, 50000), { align: 'left', lineGap: 4 });
        doc.end();
    });
}

function createImagePdfBuffer(imageBuffer) {
    return new Promise((resolve, reject) => {
        const doc = new PDFDocument({ autoFirstPage: true, margin: 36 });
        const chunks = [];
        doc.on('data', (chunk) => chunks.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        try {
            const pageW = doc.page.width - 72;
            const pageH = doc.page.height - 72;
            doc.image(imageBuffer, 36, 36, { fit: [pageW, pageH], align: 'center', valign: 'center' });
            doc.end();
        } catch (err) {
            reject(err);
        }
    });
}

function applyAudioFilter(inputBuffer, audioFilters) {
    return runWithTempFiles(inputBuffer, 'mp3', (inPath, outPath) => {
        return new Promise((resolve, reject) => {
            ffmpeg(inPath)
                .noVideo()
                .audioFilters(audioFilters)
                .audioCodec('libmp3lame')
                .audioBitrate(128)
                .toFormat('mp3')
                .on('error', reject)
                .on('end', resolve)
                .save(outPath);
        });
    });
}

mastermindcreat(
    {
        pattern: 'tomp3',
        alias: ['toaudio'],
        category: 'Media',
        desc: 'Convert quoted video/audio to MP3',
        react: '🎵',
    },
    async ({ sock, m, chatJid, quoted, reply }) => {
        const target = getMediaTarget(m, quoted, ['videoMessage', 'audioMessage']);
        if (!target) return reply('Reply to a video or audio message with tomp3.');
        try {
            const input = await safeDownload(target.source);
            const mp3 = await runWithTempFiles(input, 'mp3', (inPath, outPath) => {
                return new Promise((resolve, reject) => {
                    ffmpeg(inPath)
                        .noVideo()
                        .audioCodec('libmp3lame')
                        .audioBitrate(128)
                        .toFormat('mp3')
                        .on('error', reject)
                        .on('end', resolve)
                        .save(outPath);
                });
            });
            await sock.sendMessage(chatJid, { audio: mp3, mimetype: 'audio/mpeg', ptt: false }, { quoted: m });
        } catch (err) {
            await reply(`Conversion failed: ${err.message}`);
        }
    }
);

mastermindcreat(
    {
        pattern: 'toptt',
        alias: ['tovoice'],
        category: 'Media',
        desc: 'Convert quoted audio/video to a WhatsApp voice note',
        react: '🎤',
    },
    async ({ sock, m, chatJid, quoted, reply }) => {
        const target = getMediaTarget(m, quoted, ['audioMessage', 'videoMessage']);
        if (!target) return reply('Reply to an audio or video message with toptt.');
        try {
            const input = await safeDownload(target.source);
            const ogg = await runWithTempFiles(input, 'ogg', (inPath, outPath) => {
                return new Promise((resolve, reject) => {
                    ffmpeg(inPath)
                        .noVideo()
                        .audioCodec('libopus')
                        .audioBitrate(24)
                        .audioChannels(1)
                        .audioFrequency(16000)
                        .toFormat('ogg')
                        .on('error', reject)
                        .on('end', resolve)
                        .save(outPath);
                });
            });
            await sock.sendMessage(chatJid, { audio: ogg, mimetype: 'audio/ogg; codecs=opus', ptt: true }, { quoted: m });
        } catch (err) {
            await reply(`Voice note conversion failed: ${err.message}`);
        }
    }
);

mastermindcreat(
    {
        pattern: 'tovideo',
        alias: ['tomp4'],
        category: 'Media',
        desc: 'Convert quoted audio into a simple MP4 video',
        react: '🎬',
    },
    async ({ sock, m, chatJid, quoted, reply }) => {
        const target = getMediaTarget(m, quoted, ['audioMessage']);
        if (!target) return reply('Reply to an audio message with tovideo.');
        try {
            const input = await safeDownload(target.source);
            const mp4 = await runWithTempFiles(input, 'mp4', (inPath, outPath) => {
                return new Promise((resolve, reject) => {
                    ffmpeg()
                        .input('color=black:s=640x360:r=1')
                        .inputOptions(['-f lavfi'])
                        .input(inPath)
                        .outputOptions(['-shortest', '-preset ultrafast', '-movflags faststart', '-pix_fmt yuv420p'])
                        .videoCodec('libx264')
                        .audioCodec('aac')
                        .toFormat('mp4')
                        .on('error', reject)
                        .on('end', resolve)
                        .save(outPath);
                });
            });
            await sock.sendMessage(chatJid, { video: mp4, mimetype: 'video/mp4' }, { quoted: m });
        } catch (err) {
            await reply(`Video conversion failed: ${err.message}`);
        }
    }
);

mastermindcreat(
    {
        pattern: 'bass',
        category: 'Media',
        desc: 'Apply bass boost effect to quoted audio',
        react: '🔊',
    },
    async ({ sock, m, chatJid, quoted, reply }) => {
        const target = getMediaTarget(m, quoted, ['audioMessage', 'videoMessage']);
        if (!target) return reply('Reply to an audio/video message with bass.');
        try {
            const input = await safeDownload(target.source);
            const out = await applyAudioFilter(input, ['equalizer=f=90:width_type=h:width=50:g=10']);
            await sock.sendMessage(chatJid, { audio: out, mimetype: 'audio/mpeg', ptt: false }, { quoted: m });
        } catch (err) {
            await reply(`Bass boost failed: ${err.message}`);
        }
    }
);

mastermindcreat(
    {
        pattern: 'slow',
        category: 'Media',
        desc: 'Slow down quoted audio (0.8x speed)',
        react: '🐢',
    },
    async ({ sock, m, chatJid, quoted, reply }) => {
        const target = getMediaTarget(m, quoted, ['audioMessage', 'videoMessage']);
        if (!target) return reply('Reply to an audio/video message with slow.');
        try {
            const input = await safeDownload(target.source);
            const out = await applyAudioFilter(input, ['atempo=0.8']);
            await sock.sendMessage(chatJid, { audio: out, mimetype: 'audio/mpeg', ptt: false }, { quoted: m });
        } catch (err) {
            await reply(`Slow effect failed: ${err.message}`);
        }
    }
);

mastermindcreat(
    {
        pattern: 'speedup',
        alias: ['fast'],
        category: 'Media',
        desc: 'Speed up quoted audio (1.35x speed)',
        react: '⏩',
    },
    async ({ sock, m, chatJid, quoted, reply }) => {
        const target = getMediaTarget(m, quoted, ['audioMessage', 'videoMessage']);
        if (!target) return reply('Reply to an audio/video message with speedup.');
        try {
            const input = await safeDownload(target.source);
            const out = await applyAudioFilter(input, ['atempo=1.35']);
            await sock.sendMessage(chatJid, { audio: out, mimetype: 'audio/mpeg', ptt: false }, { quoted: m });
        } catch (err) {
            await reply(`Speed-up effect failed: ${err.message}`);
        }
    }
);

mastermindcreat(
    {
        pattern: 'text2pdf',
        alias: ['pdf'],
        category: 'Media',
        desc: 'Convert text or quoted message into a PDF document',
        react: '📄',
    },
    async ({ sock, m, chatJid, quoted, text, reply, settings }) => {
        const content = String(text || quoted?.text || '').trim();
        if (!content) return reply('Reply to a text message or pass text: text2pdf <content>');
        try {
            const pdf = await createTextPdfBuffer(settings.botname || 'MastermindCreat', content);
            await sock.sendMessage(
                chatJid,
                {
                    document: pdf,
                    mimetype: 'application/pdf',
                    fileName: 'document.pdf',
                },
                { quoted: m }
            );
        } catch (err) {
            await reply(`PDF creation failed: ${err.message}`);
        }
    }
);

mastermindcreat(
    {
        pattern: 'notes2pdf',
        category: 'Media',
        desc: 'Export all saved notes to a PDF document',
        react: '📚',
    },
    async ({ sock, m, chatJid, isSuperUser, reply }) => {
        if (!isSuperUser) return reply('⛔ Only owner/sudo users can export notes.');
        const notes = await getNotes();
        if (!notes.length) return reply('No saved notes to export.');
        try {
            const body = notes.map((n) => `#${n.id} — ${n.title}\n${n.content}\n`).join('\n');
            const pdf = await createTextPdfBuffer('Saved Notes', body);
            await sock.sendMessage(
                chatJid,
                {
                    document: pdf,
                    mimetype: 'application/pdf',
                    fileName: 'notes.pdf',
                },
                { quoted: m }
            );
        } catch (err) {
            await reply(`Notes PDF export failed: ${err.message}`);
        }
    }
);

mastermindcreat(
    {
        pattern: 'img2pdf',
        category: 'Media',
        desc: 'Convert a quoted or attached image to a PDF',
        react: '🖼️',
    },
    async ({ sock, m, chatJid, quoted, reply }) => {
        const target = getMediaTarget(m, quoted, ['imageMessage']);
        if (!target) return reply('Reply to or send an image with img2pdf.');
        try {
            const buf = await safeDownload(target.source);
            const pdf = await createImagePdfBuffer(buf);
            await sock.sendMessage(
                chatJid,
                {
                    document: pdf,
                    mimetype: 'application/pdf',
                    fileName: 'image.pdf',
                },
                { quoted: m }
            );
        } catch (err) {
            await reply(`Image-to-PDF failed: ${err.message}`);
        }
    }
);

mastermindcreat(
    {
        pattern: 'readqr',
        alias: ['qrread'],
        category: 'Media',
        desc: 'Decode a QR code from a quoted or attached image',
        react: '🔍',
    },
    async ({ m, quoted, reply }) => {
        const target = getMediaTarget(m, quoted, ['imageMessage']);
        if (!target) return reply('Reply to or send an image containing a QR code.');
        try {
            const buf = await safeDownload(target.source);
            const image = await Jimp.read(buf);
            const decoded = await new Promise((resolve, reject) => {
                const qr = new QrCode();
                qr.callback = (err, value) => {
                    if (err) return reject(err);
                    resolve(value?.result || '');
                };
                qr.decode(image.bitmap);
            });
            if (!decoded) return reply('No QR code could be read from that image.');
            await reply(`✅ *QR Code Content:*\n${String(decoded).slice(0, 2000)}`);
        } catch (err) {
            await reply(`Failed to decode QR code: ${err.message || err}`);
        }
    }
);
