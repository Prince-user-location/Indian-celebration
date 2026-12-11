'use strict';
/* ==========================================================
   OTP SERVICE (email OTP, password reset OTP, mock-phone OTP, aur Firebase flow ka "session")
   - Code sirf HMAC hash ke roop me save hota hai
   - Expiry 5 min, resend cooldown 60 sec, galat koshish limit 5 (sab config se)
   - Sab kuch database ke atomic updates se: parallel requests se bhi limit nahi tootti
   ========================================================== */
const crypto = require('crypto');
const { AppError } = require('../lib/errors');
const { isDupKeyError } = require('../lib/repo');

function createOtpService({ otps, config, now = Date.now, randomCode }) {
    const cfg = config.otp;
    const hash = (purpose, target, code) => crypto.createHmac('sha256', cfg.hmacSecret).update(`${purpose}|${target}|${code}`).digest('hex');
    const gen = randomCode || (() => String(crypto.randomInt(0, 10 ** cfg.length)).padStart(cfg.length, '0'));
    const sameHash = (a, b) => { const x = Buffer.from(String(a), 'hex'), y = Buffer.from(String(b), 'hex'); return x.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y); };

    const cooldownError = lastSentAt => {
        const wait = Math.max(1, Math.ceil((new Date(lastSentAt).getTime() + cfg.cooldownSec * 1000 - now()) / 1000));
        return new AppError('OTP_COOLDOWN', `Naya OTP ${wait} second baad mang sakte ho.`, 429, { retryAfterSec: wait });
    };

    // Naya OTP / session banata hai. Cooldown chal raha ho to 429.
    async function issue({ purpose, target, userId, withCode = true }) {
        const t = new Date(now());
        const code = withCode ? gen() : null;
        const fields = {
            userId: String(userId), codeHash: code ? hash(purpose, target, code) : '',
            attempts: 0, consumed: false, lastSentAt: t, expiresAt: new Date(t.getTime() + cfg.ttlSec * 1000)
        };
        const out = () => ({ code, expiresInSec: cfg.ttlSec, cooldownSec: cfg.cooldownSec });

        // 1) Purana doc hai aur cooldown khatam: ek hi atomic update se badal do (do parallel request me sirf ek jeetegi)
        const replaced = await otps.updateOne({ purpose, target, lastSentAt: { $lte: new Date(t.getTime() - cfg.cooldownSec * 1000) } }, { $set: fields });
        if (replaced.matched) return out();
        // 2) Doc hai par cooldown chal raha hai
        const existing = await otps.findOne({ purpose, target });
        if (existing) throw cooldownError(existing.lastSentAt);
        // 3) Pehli baar: insert. Unique index race se bachata hai.
        try { await otps.insert(Object.assign({ purpose, target, createdAt: t }, fields)); }
        catch (e) {
            if (isDupKeyError(e)) { const ex = await otps.findOne({ purpose, target }); throw cooldownError(ex ? ex.lastSentAt : t); }
            throw e;
        }
        return out();
    }

    // Email/SMS bhejna fail ho gaya to OTP hata do, taaki user turant dobara try kar sake
    async function discard({ purpose, target }) { await otps.deleteOne({ purpose, target }); }

    // Live session mile to wapas, warna error
    async function guard({ purpose, target }) {
        const doc = await otps.findOne({ purpose, target });
        if (!doc || doc.consumed || new Date(doc.expiresAt).getTime() <= now()) throw new AppError('OTP_EXPIRED', 'OTP expire ho gaya ya mila nahi. Naya OTP mangao.', 400);
        if (doc.attempts >= cfg.maxAttempts) throw new AppError('OTP_LOCKED', 'Bahut galat koshish ho gayi. Naya OTP mangao.', 429);
        return doc;
    }

    // Galat koshish gino. Counter kabhi maxAttempts se upar nahi jata (parallel guesses bhi nahi).
    async function fail(doc) {
        const r = await otps.updateOne({ _id: doc._id, consumed: false, attempts: { $lt: cfg.maxAttempts } }, { $inc: { attempts: 1 } });
        if (!r.modified) throw new AppError('OTP_LOCKED', 'Bahut galat koshish ho gayi. Naya OTP mangao.', 429);
        return Math.max(0, cfg.maxAttempts - (doc.attempts + 1));
    }

    // Sirf ek baar use ho sakta hai
    async function consume(doc) {
        const r = await otps.updateOne({ _id: doc._id, consumed: false, attempts: { $lt: cfg.maxAttempts }, expiresAt: { $gt: new Date(now()) } }, { $set: { consumed: true } });
        return !!r.modified;
    }

    async function verify({ purpose, target, code, userId }) {
        const doc = await guard({ purpose, target });
        const invalid = left => new AppError('OTP_INVALID', left === 0 ? 'OTP galat hai. Ye aakhri koshish thi, naya OTP mangao.' : `OTP galat hai. ${left} koshish baaki hain.`, 400, { attemptsLeft: left });
        const ownerOk = userId === undefined || String(doc.userId) === String(userId);
        const codeOk = ownerOk && doc.codeHash && sameHash(doc.codeHash, hash(purpose, target, code));
        if (!codeOk) throw invalid(await fail(doc));
        if (!(await consume(doc))) throw new AppError('OTP_INVALID', 'OTP ab valid nahi hai. Naya OTP mangao.', 400, { attemptsLeft: 0 });
        return { userId: doc.userId };
    }

    return { issue, discard, guard, fail, consume, verify };
}
module.exports = { createOtpService };
