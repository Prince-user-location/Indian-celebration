'use strict';
/* HTTP ka kaam: validated data lo, auth.service ko do, jawab (aur refresh cookie) bhejo. Business logic yahan nahi. */
const { AppError } = require('../lib/errors');

function parseCookies(header) {
    const out = {};
    String(header || '').split(';').forEach(part => {
        const i = part.indexOf('=');
        if (i < 0) return;
        const k = part.slice(0, i).trim();
        if (!k) return;
        const v = part.slice(i + 1).trim();
        try { out[k] = decodeURIComponent(v); } catch (e) { out[k] = v; }
    });
    return out;
}

function serializeCookie(name, value, { maxAgeSec, path, secure }) {
    const parts = [
        `${name}=${encodeURIComponent(value)}`, `Path=${path}`, `Max-Age=${maxAgeSec}`,
        `Expires=${new Date(maxAgeSec > 0 ? Date.now() + maxAgeSec * 1000 : 0).toUTCString()}`,
        'HttpOnly', 'SameSite=Strict'
    ];
    if (secure) parts.push('Secure');
    return parts.join('; ');
}

const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function createAuthController({ authService, config }) {
    const C = config.cookie;
    const meta = req => ({ ip: req.ip, userAgent: String(req.get('user-agent') || '').slice(0, 200) });
    const ok = (res, status, body) => res.status(status).json(Object.assign({ ok: true }, body));

    // Refresh token: body me ho to wahi, warna httpOnly cookie se
    const refreshFrom = req => (req.valid && req.valid.refreshToken) || parseCookies(req.get('cookie'))[C.name] || null;
    const setRefreshCookie = (res, refresh) => res.setHeader('Set-Cookie', serializeCookie(C.name, refresh.token, { maxAgeSec: refresh.maxAgeSec, path: C.path, secure: C.secure }));
    const clearRefreshCookie = res => res.setHeader('Set-Cookie', serializeCookie(C.name, '', { maxAgeSec: 0, path: C.path, secure: C.secure }));

    function sessionBody(session) {
        const body = { accessToken: session.accessToken, tokenType: 'Bearer', expiresIn: session.expiresIn, user: session.user, refreshExpiresAt: session.refresh.expiresAt };
        if (C.refreshInBody) body.refreshToken = session.refresh.token;
        return body;
    }

    return {
        register: wrap(async (req, res) => ok(res, 201, await authService.register(req.valid))),
        sendEmailOtp: wrap(async (req, res) => ok(res, 200, await authService.sendEmailOtp(req.valid))),
        verifyEmailOtp: wrap(async (req, res) => ok(res, 200, await authService.verifyEmailOtp(req.valid))),
        sendPhoneOtp: wrap(async (req, res) => ok(res, 200, await authService.sendPhoneOtp(req.valid))),
        verifyPhoneOtp: wrap(async (req, res) => ok(res, 200, await authService.verifyPhoneOtp(req.valid))),

        login: wrap(async (req, res) => {
            const session = await authService.login(Object.assign({}, req.valid, { meta: meta(req) }));
            setRefreshCookie(res, session.refresh);
            ok(res, 200, sessionBody(session));
        }),

        refresh: wrap(async (req, res) => {
            const token = refreshFrom(req);
            if (!token) throw new AppError('REFRESH_MISSING', 'Refresh token nahi mila. Dobara login karo.', 401);
            try {
                const session = await authService.refresh({ refreshToken: token, meta: meta(req) });
                setRefreshCookie(res, session.refresh);
                ok(res, 200, sessionBody(session));
            } catch (e) { clearRefreshCookie(res); throw e; }
        }),

        logout: wrap(async (req, res) => {
            await authService.logout({ refreshToken: refreshFrom(req), allDevices: !!(req.valid && req.valid.allDevices), userId: req.auth && req.auth.userId });
            clearRefreshCookie(res);
            ok(res, 200, { loggedOut: true });
        }),

        forgotPassword: wrap(async (req, res) => ok(res, 200, await authService.forgotPassword(req.valid))),
        resetPassword: wrap(async (req, res) => ok(res, 200, await authService.resetPassword(req.valid))),
        me: wrap(async (req, res) => ok(res, 200, await authService.getMe(req.auth.userId)))
    };
}
module.exports = { createAuthController, parseCookies, serializeCookie };
