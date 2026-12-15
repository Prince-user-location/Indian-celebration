const { rateLimit } = require('express-rate-limit');
const base = { windowMs: 15 * 60_000, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many requests, try later' } };
exports.ipLimiter = rateLimit({ ...base, limit: 200 });
exports.userLimiter = rateLimit({ ...base, limit: 30, keyGenerator: (req) => `u:${req.user ? req.user.id : 'anon'}` });
