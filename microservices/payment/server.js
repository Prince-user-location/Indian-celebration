const cfg = require('./config/config');
const mongoose = require('mongoose');
const app = require('./app');
const log = require('./lib/logger');
(async () => {
  await mongoose.connect(cfg.mongoUri);
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  app.listen(cfg.port, () => log.info('payment-service running', { port: cfg.port }));
})().catch((e) => { console.error(e); process.exit(1); });
