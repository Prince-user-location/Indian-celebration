'use strict';
/* ==========================================================
   SERVER: yahan se service chalti hai:  node server.js   (ya: npm start)
   Kaam: config check -> MongoDB Atlas connect -> indexes banao -> app start
   ========================================================== */
const { load, validate } = require('./config/Config');
const { createLogger } = require('./lib/logger');

async function start() {
    const config = load();
    const logger = createLogger();
    const { errors, warnings } = validate(config);
    warnings.forEach(w => logger.warn('CONFIG:', w));
    if (errors.length) { errors.forEach(e => logger.error('CONFIG ERROR:', e)); throw new Error('Config theek karo (upar likha hai), phir dobara chalao.'); }

    const mongoose = require('mongoose');
    await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 10000, dbName: config.dbName });
    logger.info('MongoDB Atlas connected');

    const User = require('./models/User')(mongoose);
    const Otp = require('./models/Otp')(mongoose);
    const RefreshToken = require('./models/RefreshToken')(mongoose);
    await Promise.all([User.init(), Otp.init(), RefreshToken.init()]);       // unique/TTL indexes pakke ban jayein

    const { mongoRepo } = require('./lib/repo');
    const { createApp } = require('./App');
    const app = createApp({ config, logger, repos: { users: mongoRepo(User), otps: mongoRepo(Otp), refreshTokens: mongoRepo(RefreshToken) } });

    const server = app.listen(config.port, () => {
        logger.info(`auth-service chal raha hai: port ${config.port} | phone OTP mode: ${config.phone.mode} | email: ${config.email.apiKey ? 'Resend' : 'MOCK'}`);
    });
    const shutdown = signal => { logger.info(signal + ': band ho raha hai'); server.close(() => mongoose.connection.close().then(() => process.exit(0))); setTimeout(() => process.exit(1), 10000).unref(); };
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('unhandledRejection', e => logger.error('unhandledRejection:', e && e.message));
    return server;
}

if (require.main === module) {
    start().catch(e => { console.error('auth-service start nahi hui:', e.message); process.exit(1); });
}
module.exports = { start };
