'use strict';
/* Brute-force se bachav: IP (ya email) ke hisaab se fixed-window rate limit. Limits config.rateLimits me. */
const { AppError } = require('../lib/errors');

function createRateLimiter({ cache, config, logger = console }) {
    // limit('login') ya limit('loginEmail', { by: 'email', keyFn })
    return function limit(group, { by = 'ip', keyFn } = {}) {
        const rule = config.rateLimits[group];
        if (!rule) throw new Error('rate limit group nahi mila: ' + group);
        return async (req, res, next) => {
            try {
                const id = keyFn ? keyFn(req) : req.ip;
                const n = await cache.incr(`rl:${group}:${by}:${id}`, rule.windowSec);
                res.set('RateLimit-Limit', String(rule.max));
                res.set('RateLimit-Remaining', String(Math.max(0, rule.max - n)));
                if (n > rule.max) {
                    return next(new AppError('RATE_LIMITED', 'Bahut zyada requests. Thodi der baad dobara try karo.', 429, { retryAfterSec: rule.windowSec }));
                }
            } catch (e) {
                logger.error('rate-limit error (request jaane di):', e.message);     // cache kharab ho to site na rukey
            }
            next();
        };
    };
}
module.exports = { createRateLimiter };
