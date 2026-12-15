require('dotenv').config();
const required = ['MONGO_URI', 'JWT_ACCESS_SECRET', 'INTERNAL_API_KEY', 'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET', 'ORDER_SERVICE_URL'];
if (process.env.NODE_ENV !== 'test') {
  const missing = required.filter((k) => !process.env[k]);
  if (missing.length) { console.error('Missing env:', missing.join(', ')); process.exit(1); }
}
module.exports = Object.freeze({
  port: Number(process.env.PORT || 4003),
  mongoUri: process.env.MONGO_URI,
  jwtAccessSecret: process.env.JWT_ACCESS_SECRET,
  internalKey: process.env.INTERNAL_API_KEY,
  orderServiceUrl: String(process.env.ORDER_SERVICE_URL || '').replace(/\/$/, ''),
  razorpay: Object.freeze({
    keyId: process.env.RAZORPAY_KEY_ID,
    keySecret: process.env.RAZORPAY_KEY_SECRET,
    webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET,
  }),
});
