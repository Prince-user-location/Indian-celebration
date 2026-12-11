'use strict';
/* ==========================================================
   TOKEN SERVICE
   Access token : JWT, 15 minute, alag secret
   Refresh token: JWT, 7 din, alag secret, database me sirf SHA-256 hash, har use par badalta hai (rotation)
   Purana refresh token dobara aaye to samjho chori hua: us user ke saare refresh token band.
   ========================================================== */
const crypto = require('crypto');
const jwt = require('../lib/jwt');
const { AppError } = require('../lib/errors');

const sha256 = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

function createTokenService({ refreshTokens, config, now = Date.now }) {
    const J = config.jwt;

    function issueAccess(user) {
        const token = jwt.sign({ sub: String(user._id), role: user.role, email: user.email, phone: user.phone, name: user.name, typ: 'access', iss: J.issuer }, J.accessSecret, J.accessTtlSec, now);
        return { token, expiresIn: J.accessTtlSec };
    }

    function verifyAccess(token) {
        const p = jwt.verify(token, J.accessSecret, now);
        return p && p.typ === 'access' && p.iss === J.issuer && p.sub ? p : null;
    }

    function parseRefresh(token) {
        const p = jwt.verify(token, J.refreshSecret, now);
        return p && p.typ === 'refresh' && p.iss === J.issuer && p.sub && p.jti ? p : null;
    }

    async function issueRefresh(user, meta = {}) {
        const jti = crypto.randomBytes(16).toString('hex');
        const token = jwt.sign({ sub: String(user._id), jti, typ: 'refresh', iss: J.issuer }, J.refreshSecret, J.refreshTtlSec, now);
        const expiresAt = new Date(now() + J.refreshTtlSec * 1000);
        await refreshTokens.insert({ jti, userId: String(user._id), tokenHash: sha256(token), expiresAt, revokedAt: null, replacedBy: null, ip: meta.ip || '', userAgent: meta.userAgent || '' });
        return { token, jti, expiresAt, maxAgeSec: J.refreshTtlSec };
    }

    async function revokeAllForUser(userId) {
        await refreshTokens.updateMany({ userId: String(userId), revokedAt: null }, { $set: { revokedAt: new Date(now()) } });
    }

    // Refresh token ko "kharch" karta hai (ek baar hi chalta hai). Sahi hone par userId deta hai.
    async function consumeRefresh(token) {
        const invalid = () => new AppError('REFRESH_INVALID', 'Session valid nahi hai. Dobara login karo.', 401);
        const p = parseRefresh(token);
        if (!p) throw invalid();
        const doc = await refreshTokens.findOne({ jti: p.jti });
        if (!doc || doc.userId !== p.sub || !safeEq(doc.tokenHash, sha256(token))) throw invalid();
        if (new Date(doc.expiresAt).getTime() <= now()) throw invalid();
        if (doc.revokedAt) {
            // Do tab ek saath refresh kar dein to galat alarm na bajao (chhota grace window)
            if (now() - new Date(doc.revokedAt).getTime() <= J.reuseGraceSec * 1000) throw invalid();
            await revokeAllForUser(doc.userId);
            throw new AppError('REFRESH_REUSED', 'Security ke liye sab device se logout kar diya. Dobara login karo.', 401);
        }
        const r = await refreshTokens.updateOne({ jti: p.jti, revokedAt: null }, { $set: { revokedAt: new Date(now()) } });
        if (!r.modified) throw invalid();                     // usi pal kisi aur request ne use kar liya
        return { userId: doc.userId, jti: doc.jti };
    }

    async function markReplaced(oldJti, newJti) { await refreshTokens.updateOne({ jti: oldJti }, { $set: { replacedBy: newJti } }); }

    // Logout: token valid ho to revoke, warna chupchap ok (token ke bare me kuch batana nahi)
    async function revoke(token) {
        const p = parseRefresh(token);
        if (!p) return false;
        const r = await refreshTokens.updateOne({ jti: p.jti, revokedAt: null }, { $set: { revokedAt: new Date(now()) } });
        return !!r.modified;
    }

    return { issueAccess, verifyAccess, issueRefresh, consumeRefresh, markReplaced, revoke, revokeAllForUser, parseRefresh };
}
module.exports = { createTokenService };
