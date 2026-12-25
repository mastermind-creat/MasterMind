'use strict';

const crypto = require('crypto');

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const MAX_FAILED_ATTEMPTS = 8;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000;

const sessions = new Map(); // token -> { createdAt, expiresAt }
const failedAttempts = new Map(); // ip -> { count, resetAt }

let claimedHash = null; // { saltHex, hashHex }
let claiming = false;

function getEnvPassword() {
    return (process.env.DASHBOARD_PASSWORD || '').trim();
}

function hashPassword(password) {
    const salt = crypto.randomBytes(16);
    const hash = crypto.scryptSync(String(password), salt, 64);
    return {
        saltHex: salt.toString('hex'),
        hashHex: hash.toString('hex'),
    };
}

function verifyPasswordHash(password, stored) {
    if (!stored?.saltHex || !stored?.hashHex) return false;
    const salt = Buffer.from(stored.saltHex, 'hex');
    const expected = Buffer.from(stored.hashHex, 'hex');
    const derived = crypto.scryptSync(String(password), salt, expected.length);
    return crypto.timingSafeEqual(derived, expected);
}

function verifyEnvPassword(password, envPass) {
    const a = crypto.createHash('sha256').update(String(password)).digest();
    const b = crypto.createHash('sha256').update(String(envPass)).digest();
    return crypto.timingSafeEqual(a, b);
}

function getAuthMode() {
    if (getEnvPassword()) return 'env';
    if (claimedHash) return 'claimed';
    return 'setup';
}

function isRateLimited(ip) {
    const entry = failedAttempts.get(ip);
    if (!entry) return false;
    if (Date.now() > entry.resetAt) {
        failedAttempts.delete(ip);
        return false;
    }
    return entry.count >= MAX_FAILED_ATTEMPTS;
}

function recordFailure(ip) {
    const now = Date.now();
    const entry = failedAttempts.get(ip);
    if (!entry || now > entry.resetAt) {
        failedAttempts.set(ip, { count: 1, resetAt: now + LOCKOUT_WINDOW_MS });
    } else {
        entry.count += 1;
    }
}

function clearFailures(ip) {
    failedAttempts.delete(ip);
}

function issueToken() {
    const token = crypto.randomBytes(32).toString('base64url');
    const now = Date.now();
    sessions.set(token, { createdAt: now, expiresAt: now + TOKEN_TTL_MS });
    return token;
}

function revokeToken(token) {
    if (token) sessions.delete(token);
}

function extractBearer(req) {
    const header = String(req.headers?.authorization || '');
    if (!header.startsWith('Bearer ')) return '';
    return header.slice(7).trim();
}

function isValidToken(token) {
    if (!token) return false;
    const entry = sessions.get(token);
    if (!entry) return false;
    if (Date.now() > entry.expiresAt) {
        sessions.delete(token);
        return false;
    }
    return true;
}

function requireAuth(req, res, next) {
    const token = extractBearer(req);
    if (!isValidToken(token)) {
        return res.status(401).json({ error: 'Unauthorized. Please sign in.' });
    }
    req.authToken = token;
    next();
}

function handleClaimSetup(password) {
    if (getEnvPassword()) {
        return { ok: false, status: 409, error: 'Dashboard password is already configured via environment variable.' };
    }
    if (claimedHash || claiming) {
        return { ok: false, status: 409, error: 'Admin password has already been claimed.' };
    }
    const clean = String(password || '');
    if (clean.length < 8 || clean.length > 128) {
        return { ok: false, status: 400, error: 'Password must be between 8 and 128 characters.' };
    }
    claiming = true;
    try {
        claimedHash = hashPassword(clean);
        const token = issueToken();
        return { ok: true, token };
    } finally {
        claiming = false;
    }
}

function handleLogin(password, ip = 'unknown') {
    if (isRateLimited(ip)) {
        return { ok: false, status: 429, error: 'Too many failed attempts. Please wait and try again.' };
    }
    const mode = getAuthMode();
    if (mode === 'setup') {
        return { ok: false, status: 400, error: 'No admin password is set yet. Complete initial setup first.' };
    }
    const clean = String(password || '');
    if (!clean) {
        return { ok: false, status: 400, error: 'Password is required.' };
    }
    const valid =
        mode === 'env'
            ? verifyEnvPassword(clean, getEnvPassword())
            : verifyPasswordHash(clean, claimedHash);
    if (!valid) {
        recordFailure(ip);
        return { ok: false, status: 401, error: 'Invalid password.' };
    }
    clearFailures(ip);
    return { ok: true, token: issueToken() };
}

module.exports = {
    getAuthMode,
    handleClaimSetup,
    handleLogin,
    revokeToken,
    extractBearer,
    requireAuth,
};
