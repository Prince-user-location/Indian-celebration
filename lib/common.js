'use strict';
/* Express ke saanjhe helpers: gateway ki pehchaan, identity headers, error format */
const crypto = require('crypto');
const { AppError } = require('./errors');

const safeEqual = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

// Service sirf gateway (ya doosri service) se baat kare: header x-internal-key = INTERNAL_API_KEY
function requireGateway(key) {
    return (req, res, next) => {
        if (!key) return res.status(503).json({ ok: false, error: { code: 'NOT_CONFIGURED', message: 'INTERNAL_API_KEY set nahi hai' } });
        if (!safeEqual(req.get('x-internal-key') || '', key)) return res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Sirf gateway se access' } });
        next();
    };
}

// Gateway token verify karke ye headers lagata hai. Sirf requireGateway ke baad bharosa karo.
function getIdentity(req) {
    const id = req.get('x-user-id');
    if (!id) return null;
    let name = req.get('x-user-name') || '';
    try { name = decodeURIComponent(name); } catch (e) { /* as is */ }
    return { id, email: req.get('x-user-email') || '', phone: req.get('x-user-phone') || '', name, role: req.get('x-user-role') || 'customer' };
}
const isAdmin = id => !!id && id.role === 'admin';

const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function errorHandler(logger = console) {
    // eslint-disable-next-line no-unused-vars
    return (err, req, res, next) => {
        if (res.headersSent) return next(err);
        if (err instanceof AppError) {
            const body = { ok: false, error: { code: err.code, message: err.message } };
            if (err.extra !== undefined) body.error.details = err.extra;
            return res.status(err.status).json(body);
        }
        if (err && err.type === 'entity.too.large') return res.status(413).json({ ok: false, error: { code: 'TOO_LARGE', message: 'Data bahut bada hai' } });
        if (err && err.type === 'entity.parse.failed') return res.status(400).json({ ok: false, error: { code: 'BAD_JSON', message: 'JSON galat hai' } });
        logger.error('unhandled:', err && err.stack || err);
        res.status(500).json({ ok: false, error: { code: 'INTERNAL', message: 'Server me dikkat aayi' } });
    };
}
const notFound = (req, res) => res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Route nahi mila' } });

module.exports = { requireGateway, getIdentity, isAdmin, wrap, errorHandler, notFound, safeEqual };
