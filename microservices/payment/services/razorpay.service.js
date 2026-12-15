const cfg = require('../config/config');
const log = require('../lib/logger');
const { AppError } = require('../middleware/error.middleware');
const AUTH = 'Basic ' + Buffer.from(`${cfg.razorpay.keyId}:${cfg.razorpay.keySecret}`).toString('base64');

async function call(method, path, body) {
  let res;
  try {
    res = await fetch('https://api.razorpay.com/v1' + path, {
      method, headers: { 'Content-Type': 'application/json', Authorization: AUTH },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000),
    });
  } catch (e) { log.error('razorpay unreachable', { err: e.message }); throw new AppError(502, 'Payment gateway unreachable'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { log.error('razorpay error', { path, status: res.status, code: data && data.error && data.error.code }); throw new AppError(502, 'Payment gateway error'); }
  return data;
}
exports.createOrder = (amount, receipt, notes) => call('POST', '/orders', { amount, currency: 'INR', receipt: String(receipt).slice(0, 40), notes });
exports.refund = (paymentId, amount, notes) => call('POST', `/payments/${encodeURIComponent(paymentId)}/refund`, { amount, notes });
