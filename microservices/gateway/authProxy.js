'use strict';
/* AUTH GATEWAY: Browser -> /api/auth/* -> (INTERNAL_API_KEY yahan lagti hai) -> auth-service /auth/* */
const express = require('express');

const ALLOWED = new Set([
    'POST /register', 'POST /send-email-otp', 'POST /verify-email-otp',
    'POST /send-phone-otp', 'POST /verify-phone-otp', 'POST /login',
    'POST /refresh', 'POST /logout', 'POST /forgot-password', 'POST /reset-password',
    'GET /me'
]);
const FORWARD_HEADERS = ['authorization', 'cookie', 'origin', 'user-agent'];

function createAuthProxy(opts = {}) {
    const baseUrl = String(opts.baseUrl || process.env.AUTH_SERVICE_URL || `http://127.0.0.1:${process.env.AUTH_PORT || 8001}`).replace(/\/$/, '');
    const internalKey = opts.internalKey || process.env.INTERNAL_API_KEY || '';
    const timeoutMs = opts.timeoutMs || 10000;
    if (!internalKey) console.warn('AUTH GATEWAY: INTERNAL_API_KEY .env me nahi hai, login kaam nahi karega');

    const fail = (res, status, code, message) => res.status(status).json({ ok: false, error: { code, message } });
    const router = express.Router();

    router.use(async (req, res) => {
        const route = req.method + ' ' + req.path;
        if (!ALLOWED.has(route)) return fail(res, 404, 'NOT_FOUND', 'Ye raasta maujood nahi hai.');
        if (!internalKey) return fail(res, 503, 'NOT_CONFIGURED', 'Login service set nahi hai.');

        const headers = { 'x-internal-key': internalKey, accept: 'application/json', 'x-forwarded-for': req.ip || '' };
        for (const h of FORWARD_HEADERS) if (req.get(h)) headers[h] = req.get(h);
        const init = { method: req.method, headers };
        if (req.method !== 'GET') { headers['content-type'] = 'application/json'; init.body = JSON.stringify(req.body || {}); }

        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), timeoutMs);
        init.signal = ctl.signal;
        try {
            const up = await fetch(baseUrl + '/auth' + req.path, init);
            const text = await up.text();
            res.status(up.status);
            res.set('Cache-Control', 'no-store');
            const ct = up.headers.get('content-type'); if (ct) res.set('Content-Type', ct);
            const ra = up.headers.get('retry-after'); if (ra) res.set('Retry-After', ra);
            const cookies = typeof up.headers.getSetCookie === 'function' ? up.headers.getSetCookie() : [];
            if (cookies.length) res.set('Set-Cookie', cookies);
            res.send(text);
        } catch (e) {
            if (e && e.name === 'AbortError') return fail(res, 504, 'AUTH_TIMEOUT', 'Login service ne jawab nahi diya. Dobara try karo.');
            console.error('AUTH GATEWAY error:', (e && e.cause && e.cause.code) || (e && e.message));
            return fail(res, 503, 'AUTH_DOWN', 'Login service abhi band hai. Thodi der baad try karo.');
        } finally { clearTimeout(timer); }
    });
    return router;
}

module.exports = createAuthProxy;
