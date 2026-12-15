const crypto = require('crypto');
const cfg = require('../config/config');
const hmac = (secret, data) => crypto.createHmac('sha256', secret).update(data).digest('hex');
function safeEqual(a, b) {
  const A = Buffer.from(String(a)), B = Buffer.from(String(b));
  return A.length === B.length && crypto.timingSafeEqual(A, B);
}
exports.verifyPaymentSignature = (orderId, paymentId, signature) =>
  safeEqual(hmac(cfg.razorpay.keySecret, `${orderId}|${paymentId}`), signature || '');
exports.verifyWebhookSignature = (rawBody, signature) =>
  safeEqual(hmac(cfg.razorpay.webhookSecret, rawBody), signature || '');
