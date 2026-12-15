const Payment = require('../models/payment');
const Transaction = require('../models/transaction');
const rz = require('./razorpay.service');
const verification = require('./verification.service');
const cfg = require('../config/config');
const log = require('../lib/logger');
const { AppError } = require('../middleware/error.middleware');

const toPaise = (rupees) => Math.round(Number(rupees) * 100);
const tx = (paymentId, type, extra = {}) =>
  Transaction.create({ paymentId, type, ...extra }).catch((e) => log.error('transaction log failed', { err: e.message }));

// Order service contract: { id, userId, amount (rupees), status: 'pending_payment' }
async function fetchOrder(orderId) {
  let res;
  try {
    res = await fetch(`${cfg.orderServiceUrl}/internal/orders/${encodeURIComponent(orderId)}`, {
      headers: { 'x-internal-key': cfg.internalKey }, signal: AbortSignal.timeout(8000),
    });
  } catch (e) { log.error('order service unreachable', { err: e.message }); throw new AppError(502, 'Order service unreachable'); }
  if (res.status === 404) throw new AppError(404, 'Order not found');
  if (!res.ok) throw new AppError(502, 'Order service error');
  return res.json();
}
async function notifyOrder(orderId, paymentId) {
  try {
    const res = await fetch(`${cfg.orderServiceUrl}/internal/orders/${encodeURIComponent(orderId)}/payment`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-internal-key': cfg.internalKey },
      body: JSON.stringify({ status: 'paid', paymentId }), signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) log.warn('order notify failed', { orderId, status: res.status });
  } catch (e) { log.warn('order notify failed', { orderId, err: e.message }); }
}

exports.create = async (user, orderId) => {
  const order = await fetchOrder(orderId);
  if (String(order.userId) !== String(user.id)) throw new AppError(403, 'Not your order');
  if (order.status !== 'pending_payment') throw new AppError(409, 'Order is not payable');
  const amount = toPaise(order.amount);
  if (!Number.isInteger(amount) || amount < 100) throw new AppError(422, 'Invalid order amount');

  let p = await Payment.findOne({ orderId });
  if (p && p.status !== 'created') throw new AppError(409, 'Order already paid');
  if (!p || p.amount !== amount) {
    const ro = await rz.createOrder(amount, orderId, { orderId, userId: String(user.id) });
    if (p) {
      p = await Payment.findOneAndUpdate({ _id: p._id, status: 'created' }, { amount, razorpayOrderId: ro.id }, { new: true });
      if (!p) throw new AppError(409, 'Order already paid');
    } else {
      try {
        p = await Payment.create({ orderId, userId: String(user.id), amount, razorpayOrderId: ro.id });
        await tx(p._id, 'order_created', { amount });
      } catch (e) {
        if (e.code !== 11000) throw e;
        p = await Payment.findOne({ orderId });
        if (!p || p.status !== 'created') throw new AppError(409, 'Order already paid');
      }
    }
  }
  return { paymentId: p.id, razorpayOrderId: p.razorpayOrderId, amount: p.amount, currency: p.currency, keyId: cfg.razorpay.keyId };
};

// Ek hi jagah se paid mark hota hai; dobara chalane par kuch nahi badalta
async function markPaid(filter, razorpayPaymentId, source) {
  const p = await Payment.findOneAndUpdate({ ...filter, status: 'created' }, { status: 'paid', razorpayPaymentId, paidAt: new Date() }, { new: true });
  if (p) {
    await tx(p._id, 'payment_paid', { amount: p.amount, razorpayPaymentId, meta: { source } });
    await notifyOrder(p.orderId, razorpayPaymentId);
  }
  return p;
}
exports.markPaid = markPaid;

exports.verify = async (user, b) => {
  const p = await Payment.findOne({ razorpayOrderId: b.razorpay_order_id, userId: String(user.id) });
  if (!p) throw new AppError(404, 'Payment not found');
  if (!verification.verifyPaymentSignature(b.razorpay_order_id, b.razorpay_payment_id, b.razorpay_signature)) {
    throw new AppError(400, 'Invalid payment signature');
  }
  await markPaid({ _id: p._id }, b.razorpay_payment_id, 'client_verify');
  const fresh = await Payment.findById(p._id);
  return { status: fresh.status, orderId: fresh.orderId };
};

exports.status = async (user, orderId) => {
  const p = await Payment.findOne({ orderId, userId: String(user.id) });
  if (!p) throw new AppError(404, 'Payment not found');
  return { orderId: p.orderId, status: p.status, amount: p.amount, refundedAmount: p.refundedAmount };
};
