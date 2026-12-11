'use strict';
/* ==========================================================
   PHONE SERVICE (mobile verification)
   mode "firebase": SMS Firebase Phone Authentication bhejta hai (browser me Firebase SDK se).
                    Browser ko Firebase se jo idToken milta hai wo yahan verify hota hai (Google ki public keys se).
   mode "mock"    : sirf development. OTP server console me dikhta hai, SMS nahi jata. Production me band.
   ========================================================== */
const crypto = require('crypto');
const { AppError } = require('../lib/errors');

const PURPOSE = 'phone_verify';
const CERT_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

function createPhoneService({ otpService, config, http, cache, logger, now = Date.now, sendSms }) {
    const mode = config.phone.mode;
    const projectId = config.phone.firebaseProjectId;
    const smsSender = sendSms || (async ({ to, text }) => { logger.warn(`[MOCK SMS] to=${to} text="${text}"`); });
    const unavailable = () => new AppError('PHONE_VERIFY_UNAVAILABLE', 'Mobile verification abhi available nahi hai. Thodi der baad try karo.', 503);

    /* ---------- Firebase ID token verify ---------- */
    async function getCerts(force) {
        if (!force) { const hit = await cache.get('fb:certs'); if (hit) return hit; }
        let r;
        try { r = await http.json(CERT_URL, { timeoutMs: 8000 }); } catch (e) { logger.error('Firebase certs fetch fail:', e.message); throw unavailable(); }
        if (!r.ok || !r.data || typeof r.data !== 'object') throw unavailable();
        const cc = r.headers && (typeof r.headers.get === 'function' ? r.headers.get('cache-control') : r.headers['cache-control']);
        const m = /max-age=(\d+)/.exec(cc || '');
        await cache.set('fb:certs', r.data, Math.min(86400, Math.max(60, m ? Number(m[1]) : 3600)));
        return r.data;
    }

    async function verifyFirebaseIdToken(idToken) {
        const bad = msg => new AppError('PHONE_TOKEN_INVALID', msg || 'Mobile verification token galat hai. Dobara OTP se verify karo.', 400);
        const parts = String(idToken).split('.');
        if (parts.length !== 3) throw bad();
        let header, p;
        try {
            header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
            p = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
        } catch (e) { throw bad(); }
        if (!header || header.alg !== 'RS256' || typeof header.kid !== 'string' || !p || typeof p !== 'object') throw bad();

        let certs = await getCerts(false);
        let cert = certs[header.kid];
        if (!cert) { certs = await getCerts(true); cert = certs[header.kid]; }      // Google ne key badli ho sakti hai
        if (!cert) throw bad();
        let sigOk = false;
        try { sigOk = crypto.createVerify('RSA-SHA256').update(parts[0] + '.' + parts[1]).verify(cert, Buffer.from(parts[2], 'base64url')); } catch (e) { sigOk = false; }
        if (!sigOk) throw bad();

        const t = now(), skew = 60 * 1000;
        if (p.aud !== projectId || p.iss !== 'https://securetoken.google.com/' + projectId) throw bad();
        if (typeof p.sub !== 'string' || !p.sub || p.sub.length > 128) throw bad();
        if (!p.exp || p.exp * 1000 <= t) throw bad('Verification token expire ho gaya. Dobara OTP se verify karo.');
        if (!p.iat || p.iat * 1000 > t + skew) throw bad();
        if (!p.auth_time || p.auth_time * 1000 > t + skew || p.auth_time * 1000 < t - config.phone.maxAuthAgeSec * 1000) throw bad('Verification purana ho gaya. Dobara OTP se verify karo.');
        if (!p.firebase || p.firebase.sign_in_provider !== 'phone' || typeof p.phone_number !== 'string') throw bad();
        return p;
    }

    /* ---------- OTP shuru karna ---------- */
    async function start(user) {
        if (mode === 'mock') {
            if (config.isProd) throw new AppError('PHONE_NOT_CONFIGURED', 'Mobile OTP service set nahi hai.', 503);
            const r = await otpService.issue({ purpose: PURPOSE, target: user.phone, userId: user._id, withCode: true });
            try {
                await smsSender({ to: user.phone, text: `${config.brandName}: aapka mobile verification code ${r.code} hai. ${Math.round(config.otp.ttlSec / 60)} minute me expire hoga.` });
            } catch (e) {
                await otpService.discard({ purpose: PURPOSE, target: user.phone });
                throw new AppError('SMS_SEND_FAILED', 'SMS nahi bhej paye. Dobara try karo.', 502);
            }
            return { provider: 'mock', expiresInSec: r.expiresInSec, cooldownSec: r.cooldownSec, code: r.code };
        }
        if (!projectId) throw new AppError('PHONE_NOT_CONFIGURED', 'Mobile OTP service set nahi hai.', 503);
        // Firebase mode: SMS browser se Firebase bhejta hai. Hum sirf 5 minute ka session + cooldown + attempt limit rakhte hain.
        const r = await otpService.issue({ purpose: PURPOSE, target: user.phone, userId: user._id, withCode: false });
        return { provider: 'firebase', expiresInSec: r.expiresInSec, cooldownSec: r.cooldownSec };
    }

    /* ---------- OTP / token verify ---------- */
    async function verify({ user, otp, idToken }) {
        if (mode === 'mock') {
            if (config.isProd) throw new AppError('PHONE_NOT_CONFIGURED', 'Mobile OTP service set nahi hai.', 503);
            if (!otp) throw new AppError('OTP_REQUIRED', 'OTP daalo.', 400);
            await otpService.verify({ purpose: PURPOSE, target: user.phone, code: otp, userId: user._id });
            return {};
        }
        if (!projectId) throw new AppError('PHONE_NOT_CONFIGURED', 'Mobile OTP service set nahi hai.', 503);
        if (!idToken) throw new AppError('ID_TOKEN_REQUIRED', 'Firebase se mila idToken bhejo.', 400);
        const doc = await otpService.guard({ purpose: PURPOSE, target: user.phone });
        const rejectAndCount = async err => { const left = await otpService.fail(doc); throw new AppError(err.code, err.message, 400, { attemptsLeft: left }); };
        if (String(doc.userId) !== String(user._id)) return rejectAndCount(new AppError('PHONE_TOKEN_INVALID', 'Mobile verification token galat hai.', 400));
        let claims;
        try {
            claims = await verifyFirebaseIdToken(idToken);
            if (claims.phone_number !== user.phone) throw new AppError('PHONE_MISMATCH', 'Ye token is mobile number ka nahi hai.', 400);
        } catch (e) {
            if (!(e instanceof AppError) || e.code === 'PHONE_VERIFY_UNAVAILABLE') throw e;   // Google down ho to attempt mat gino
            return rejectAndCount(e);
        }
        if (!(await otpService.consume(doc))) throw new AppError('OTP_INVALID', 'Verification ab valid nahi hai. Dobara shuru karo.', 400);
        return { firebaseUid: claims.sub };
    }

    return { start, verify, verifyFirebaseIdToken, mode };
}
module.exports = { createPhoneService };
