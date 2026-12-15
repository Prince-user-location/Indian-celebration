const express = require('express');
const helmet = require('helmet');
const { errorHandler } = require('./middleware/error.middleware');
const app = express();
app.set('trust proxy', Number(process.env.TRUST_PROXY || 0));
if (process.env.ENABLE_DEV_PAGE === '1' && process.env.NODE_ENV !== 'production') app.use('/dev', require('./routes/dev.routes')); // sirf local test
app.use(helmet());
app.get('/health', (req, res) => res.json({ ok: true }));
app.use('/payments/webhook', express.raw({ type: 'application/json', limit: '200kb' })); // json se PEHLE
app.use(express.json({ limit: '10kb' }));
app.use('/payments', require('./routes/payment.routes'));
app.use((req, res) => res.status(404).json({ message: 'Not found' }));
app.use(errorHandler);
module.exports = app;
