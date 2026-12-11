'use strict';
/* Central error handler: har error ek hi format me. Asli (andar ki) galti user ko kabhi nahi dikhti. */
const { AppError } = require('../lib/errors');
const { isDupKeyError } = require('../lib/repo');

const send = (res, status, code, message, details) =>
    res.status(status).json({ ok: false, error: Object.assign({ code, message }, details !== undefined ? { details } : {}) });

function errorHandler(logger = console) {
    // eslint-disable-next-line no-unused-vars
    return (err, req, res, next) => {
        if (res.headersSent) return next(err);
        if (err instanceof AppError) {
            if (err.extra && err.extra.retryAfterSec) res.set('Retry-After', String(err.extra.retryAfterSec));
            return send(res, err.status, err.code, err.message, err.extra);
        }
        if (isDupKeyError(err)) return send(res, 409, 'DUPLICATE', 'Ye details pehle se registered hain.');
        if (err && err.type === 'entity.too.large') return send(res, 413, 'TOO_LARGE', 'Request bahut badi hai.');
        if (err && (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400))) return send(res, 400, 'BAD_JSON', 'JSON galat hai.');
        logger.error('unhandled error:', err && err.stack ? err.stack : err);
        return send(res, 500, 'INTERNAL', 'Server me dikkat aayi. Thodi der baad try karo.');
    };
}

const notFound = (req, res) => send(res, 404, 'NOT_FOUND', 'Ye route maujood nahi hai.');

module.exports = { errorHandler, notFound };
