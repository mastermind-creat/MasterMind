const dns = require('dns').promises;
const net = require('net');
const axios = require('axios');
const cheerio = require('cheerio');
const { mastermindcreat } = require('../commandHandler');

function isPrivateIp(ip) {
    if (!ip) return true;
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:')) return true;

    const v4 = lower.startsWith('::ffff:') ? lower.slice(7) : lower;
    if (net.isIP(v4) !== 4) {
        return false;
    }
    const parts = v4.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
}

async function validatePublicHttpUrl(rawUrl) {
    let parsed;
    try {
        parsed = new URL(String(rawUrl || '').trim());
    } catch (_) {
        throw new Error('Please provide a valid URL starting with https:// or http://');
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new Error('Only http:// and https:// URLs are allowed.');
    }
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
        throw new Error('Private or local addresses are not allowed.');
    }
    if (net.isIP(host)) {
        if (isPrivateIp(host)) throw new Error('Private or local IP addresses are not allowed.');
        return parsed.toString();
    }
    const resolved = await dns.lookup(host, { all: true });
    if (!resolved.length || resolved.some((entry) => isPrivateIp(entry.address))) {
        throw new Error('Host resolves to a restricted IP address.');
    }
    return parsed.toString();
}

const FONT_MAPS = {
    bold: {
        a: '𝐚', b: '𝐛', c: '𝐜', d: '𝐝', e: '𝐞', f: '𝐟', g: '𝐠', h: '𝐡', i: '𝐢', j: '𝐣', k: '𝐤', l: '𝐥', m: '𝐦',
        n: '𝐧', o: '𝐨', p: '𝐩', q: '𝐪', r: '𝐫', s: '𝐬', t: '𝐭', u: '𝐮', v: '𝐯', w: '𝐰', x: '𝐱', y: '𝐲', z: '𝐳',
        A: '𝐀', B: '𝐁', C: '𝐂', D: '𝐃', E: '𝐄', F: '𝐅', G: '𝐆', H: '𝐇', I: '𝐈', J: '𝐉', K: '𝐊', L: '𝐋', M: '𝐌',
        N: '𝐍', O: '𝐎', P: '𝐏', Q: '𝐐', R: '𝐑', S: '𝐒', T: '𝐓', U: '𝐔', V: '𝐕', W: '𝐖', X: '𝐗', Y: '𝐘', Z: '𝐙',
        0: '𝟎', 1: '𝟏', 2: '𝟐', 3: '𝟑', 4: '𝟒', 5: '𝟓', 6: '𝟔', 7: '𝟕', 8: '𝟖', 9: '𝟗',
    },
    italic: {
        a: '𝑎', b: '𝑏', c: '𝑐', d: '𝑑', e: '𝑒', f: '𝑓', g: '𝑔', h: 'ℎ', i: '𝑖', j: '𝑗', k: '𝑘', l: '𝑙', m: '𝑚',
        n: '𝑛', o: '𝑜', p: '𝑝', q: '𝑞', r: '𝑟', s: '𝑠', t: '𝑡', u: '𝑢', v: '𝑣', w: '𝑤', x: '𝑥', y: '𝑦', z: '𝑧',
        A: '𝐴', B: '𝐵', C: '𝐶', D: '𝐷', E: '𝐸', F: '𝐹', G: '𝐺', H: '𝐻', I: '𝐼', J: '𝐽', K: '𝐾', L: '𝐿', M: '𝑀',
        N: '𝑁', O: '𝑂', P: '𝑃', Q: '𝑄', R: '𝑅', S: '𝑆', T: '𝑇', U: '𝑈', V: '𝑉', W: '𝑊', X: '𝑋', Y: '𝑌', Z: '𝑍',
    },
    script: {
        a: '𝓪', b: '𝓫', c: '𝓬', d: '𝓭', e: '𝓮', f: '𝓯', g: '𝓰', h: '𝓱', i: '𝓲', j: '𝓳', k: '𝓴', l: '𝓵', m: '𝓶',
        n: '𝓷', o: '𝓸', p: '𝓹', q: '𝓺', r: '𝓻', s: '𝓼', t: '𝓽', u: '𝓾', v: '𝓿', w: '𝔀', x: '𝔁', y: '𝔂', z: '𝔃',
        A: '𝓐', B: '𝓑', C: '𝓒', D: '𝓓', E: '𝓔', F: '𝓕', G: '𝓖', H: '𝓗', I: '𝓘', J: '𝓙', K: '𝓚', L: '𝓛', M: '𝓜',
        N: '𝓝', O: '𝓞', P: '𝓟', Q: '𝓠', R: '𝓡', S: '𝓢', T: '𝓣', U: '𝓤', V: '𝓥', W: '𝓦', X: '𝓧', Y: '𝓨', Z: '𝓩',
    },
    bubble: {
        a: 'ⓐ', b: 'ⓑ', c: 'ⓒ', d: 'ⓓ', e: 'ⓔ', f: 'ⓕ', g: 'ⓖ', h: 'ⓗ', i: 'ⓘ', j: 'ⓙ', k: 'ⓚ', l: 'ⓛ', m: 'ⓜ',
        n: 'ⓝ', o: 'ⓞ', p: 'ⓟ', q: 'ⓠ', r: 'ⓡ', s: 'ⓢ', t: 'ⓣ', u: 'ⓤ', v: 'ⓥ', w: 'ⓦ', x: 'ⓧ', y: 'ⓨ', z: 'ⓩ',
        A: 'Ⓐ', B: 'Ⓑ', C: 'Ⓒ', D: 'Ⓓ', E: 'Ⓔ', F: 'Ⓕ', G: 'Ⓖ', H: 'Ⓗ', I: 'Ⓘ', J: 'Ⓙ', K: 'Ⓚ', L: 'Ⓛ', M: 'Ⓜ',
        N: 'Ⓝ', O: 'Ⓞ', P: 'Ⓟ', Q: 'Ⓠ', R: 'Ⓡ', S: 'Ⓢ', T: 'Ⓣ', U: 'Ⓤ', V: 'Ⓥ', W: 'Ⓦ', X: 'Ⓧ', Y: 'Ⓨ', Z: 'Ⓩ',
        0: '⓪', 1: '①', 2: '②', 3: '③', 4: '④', 5: '⑤', 6: '⑥', 7: '⑦', 8: '⑧', 9: '⑨',
    },
};

function transformText(input, style) {
    const map = FONT_MAPS[style];
    if (!map) return input;
    return String(input || '')
        .split('')
        .map((ch) => map[ch] || ch)
        .join('');
}

mastermindcreat(
    {
        pattern: 'webinfo',
        alias: ['fetchmeta', 'previewlink'],
        category: 'Web',
        desc: 'Fetch title, description, and headings from a public webpage',
        react: '🌐',
    },
    async ({ args, reply }) => {
        const rawUrl = String(args[0] || '').trim();
        if (!rawUrl) return reply('Usage: webinfo <https://example.com>');
        try {
            const safeUrl = await validatePublicHttpUrl(rawUrl);
            const res = await axios.get(safeUrl, {
                timeout: 8000,
                maxRedirects: 0,
                maxContentLength: 2 * 1024 * 1024,
                responseType: 'text',
                headers: {
                    'User-Agent': 'MastermindCreatBot/1.0',
                    Accept: 'text/html,application/xhtml+xml',
                },
                validateStatus: (status) => status >= 200 && status < 400,
            });
            if (res.status >= 300 && res.status < 400) {
                return reply(`Redirect detected (${res.status}) to a different location. Pass the final URL directly.`);
            }
            const $ = cheerio.load(String(res.data || ''));
            const title = ($('title').first().text() || '').replace(/\s+/g, ' ').trim().slice(0, 200);
            const desc = (
                $('meta[name="description"]').attr('content') ||
                $('meta[property="og:description"]').attr('content') ||
                ''
            )
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 400);
            const headings = [];
            $('h1, h2').each((_, el) => {
                if (headings.length >= 5) return false;
                const t = $(el).text().replace(/\s+/g, ' ').trim().slice(0, 100);
                if (t) headings.push(`• ${t}`);
            });

            const lines = [
                `🌐 *${title || 'Untitled Page'}*`,
                `URL: ${safeUrl}`,
                desc ? `\n${desc}` : '',
                headings.length ? `\n*Top Headings:*\n${headings.join('\n')}` : '',
            ].filter(Boolean);

            await reply(lines.join('\n'));
        } catch (err) {
            await reply(`Failed to fetch webpage: ${err.message}`);
        }
    }
);

mastermindcreat(
    {
        pattern: 'fancystyles',
        alias: ['fonts'],
        category: 'Web',
        desc: 'Generate multiple stylized font variants locally',
        react: '✨',
    },
    async ({ text, reply }) => {
        const input = String(text || '').trim().slice(0, 200);
        if (!input) return reply('Usage: fancystyles <text>');
        const lines = [
            `✨ *Styled Variants:*`,
            `• Bold: ${transformText(input, 'bold')}`,
            `• Italic: ${transformText(input, 'italic')}`,
            `• Script: ${transformText(input, 'script')}`,
            `• Bubble: ${transformText(input, 'bubble')}`,
        ];
        await reply(lines.join('\n'));
    }
);

module.exports = { validatePublicHttpUrl, isPrivateIp, transformText };
