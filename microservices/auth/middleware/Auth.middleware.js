'use strict';
/* ==========================================================
   requireInternalKey : sirf gateway/doosri service (INTERNAL_API_KEY ke saath) is service se baat kar sake
   authenticate       : JWT middleware. Authorization: Bearer <accessToken> verify karke req.auth bharta hai
   optionalAuthenticate: token ho to verify, na ho to aage badho
   originGuard        : cookie wale endpoints (refresh/logout) par galat website se request roko
   ========================================================== */
const crypto = require('crypto');
const { AppError } = require('../lib/errors');

const safeEqual = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

function requireInternalKey(key) {
    return (req, res, next) => {
        if (!key) return next(new AppError('NOT_CONFIGURED', 'INTERNAL_API_KEY set nahi hai.', 503));
        if (!safeEqual(req.get('x-internal-key') || '', key)) return next(new AppError('UNAUTHORIZED', 'Sirf gateway se access allowed hai.', 401));
        next();
    };
}

function bearer(req) {
    const h = req.get('authorization') || '';
    const m = /^Bearer\s+(\S+)$/i.exec(h);
    return m ? m[1] : null;
}

function authenticate(tokenService) {
    return (req, res, next) => {
        const token = bearer(req);
        const claims = token ? tokenService.verifyAccess(token) : null;
        if (!claims) return next(new AppError('UNAUTHORIZED', 'Login karo ya dobara login karo.', 401));
        req.auth = { userId: claims.sub, role: claims.role };
        next();
    };
}

function optionalAuthenticate(tokenService) {
    return (req, res, next) => {
        const token = bearer(req);
        const claims = token ? tokenService.verifyAccess(token) : null;
        if (claims) req.auth = { userId: claims.sub, role: claims.role };
        next();
    };
}

function originGuard(allowed) {
    return (req, res, next) => {
        const origin = req.get('origin');
        if (!origin || !allowed.length || allowed.includes(origin)) return next();
        next(new AppError('ORIGIN_NOT_ALLOWED', 'Ye website allowed nahi hai.', 403));
    };
}

module.exports = { requireInternalKey, authenticate, optionalAuthenticate, originGuard };
