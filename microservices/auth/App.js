'use strict';
/* ==========================================================
   APP: sab kuch jodta hai. createApp(deps) tests me bhi use hota hai (nakli database/http ke saath).
   Middleware ka kram: helmet -> health -> INTERNAL_API_KEY check -> JSON parse -> routes -> 404 -> central error handler
   ========================================================== */
const express = require('express');
const helmet = require('helmet');

const { createOtpService } = require('./services/Otp.service');
const { createEmailService } = require('./services/Email.service');
const { createPhoneService } = require('./services/Phone.service');
const { createTokenService } = require('./services/Token.service');
const { createAuthService } = require('./services/Auth.service');
const { createAuthController } = require('./controllers/Auth.controller');
const authRoutes = require('./routes/Auth.routes');
const { requireInternalKey } = require('./middleware/Auth.middleware');
const { createRateLimiter } = require('./middleware/RateLimit.middleware');
const { errorHandler, notFound } = require('./middleware/Error.middleware');
const { createPasswordHasher } = require('./lib/password');
const { createCache } = require('./lib/cache');
const { createLogger } = require('./lib/logger');

function createApp(deps) {
    const { config, repos } = deps;
    const logger = deps.logger || createLogger();
    const http = deps.http || require('./lib/http');
    const cache = deps.cache || createCache(config, logger);
    const now = deps.now || Date.now;
    const passwordHasher = deps.passwordHasher || createPasswordHasher({ rounds: config.password.rounds });

    const otpService = createOtpService({ otps: repos.otps, config, now, randomCode: deps.randomCode });
    const tokenService = createTokenService({ refreshTokens: repos.refreshTokens, config, now });
    const emailService = createEmailService({ config, http, logger });
    const phoneService = createPhoneService({ otpService, config, http, cache, logger, now, sendSms: deps.sendSms });
    const authService = createAuthService({ users: repos.users, otpService, tokenService, emailService, phoneService, passwordHasher, config, logger, now });
    const controller = createAuthController({ authService, config });
    const limiter = createRateLimiter({ cache, config, logger });

    const app = express();
    app.disable('x-powered-by');
    app.set('trust proxy', config.trustProxy);
    app.use(helmet());

    app.get('/health', (req, res) => res.json({ ok: true, service: config.serviceName, time: new Date(now()).toISOString() }));
    app.get('/ready', async (req, res) => {
        try { await repos.users.ping(); res.json({ ok: true, db: 'up' }); }
        catch (e) { res.status(503).json({ ok: false, db: 'down' }); }
    });

    app.use('/auth', requireInternalKey(config.internalKey), express.json({ limit: '20kb' }), authRoutes({ controller, limiter, tokenService, config }));

    app.use(notFound);
    app.use(errorHandler(logger));
    app.services = { authService, otpService, tokenService, emailService, phoneService };
    return app;
}
module.exports = { createApp };
