const Payment = require('../models/payment');
const Refund = require('../models/refund');
const Transaction = require('../models/transaction');
const rz = require('./razorpay.service');
const Idem = require('../lib/idempotency');
const { AppError } = require('../middleware/error.middleware');
const S = ['paid', 'partially_refunded', 'refunded'];

async function syncStatus(id) {
  await Payment.updateOne({ _id: id, status: { $in: S }, $expr: { $gte: ['$refundedAmount', '$amount'] } }, { status: 'refunded' });
  await Payment.updateOne({ _id: id, status: { $in: S }, refundedAmount: { $gt: 0 }, $expr: { $lt: ['$refundedAmount', '$amount'] } }, { status: 'partially_refunded' });
  await Payment.updateOne({ _id: id, status: { $in: S }, refundedAmount: { $lte: 0 } }, { status: 'paid' });
}

exports.refund = (admin, paymentId, { amount, reason }, key) =>
  Idem.run(`refund:${admin.id}:${paymentId}`, key, async () => {
    const p = await Payment.findById(paymentId);
    if (!p || !S.includes(p.status) || !p.razorpayPaymentId) throw new AppError(404, 'Paid payment not found');
    const remaining = p.amount - p.refundedAmount;
    const paise = amount === undefined ? remaining : Math.round(amount * 100);
    if (paise < 100 || paise > remaining) throw new AppError(422, 'Invalid refund amount');

    // pehle paisa reserve, taaki do refund ek saath limit paar na karein
    const reserved = await Payment.findOneAndUpdate(
      { _id: p._id, status: { $in: S }, $expr: { $lte: [{ $add: ['$refundedAmount', paise] }, '$amount'] } },
      { $inc: { refundedAmount: paise } }, { new: true });
    if (!reserved) throw new AppError(409, 'Refund not possible right now');

    const rec = await Refund.create({ paymentId: p._id, amount: paise, reason, requestedBy: String(admin.id), idempotencyKey: key });
    try {
      const rr = await rz.refund(p.razorpayPaymentId, paise, { refundId: String(rec._id), reason: reason || '' });
      rec.razorpayRefundId = rr.id;
      rec.status = rr.status === 'processed' ? 'processed' : 'pending';
      await rec.save();
    } catch (e) {
      rec.status = 'failed'; await rec.save();
      await Payment.updateOne({ _id: p._id }, { $inc: { refundedAmount: -paise } });
      await syncStatus(p._id);
      throw e;
    }
    await syncStatus(p._id);
    await Transaction.create({ paymentId: p._id, type: 'refund_created', amount: paise, meta: { refundId: rec.id } }).catch(() => {});
    return { status: 201, body: { refundId: rec.id, status: rec.status, amount: paise } };
  });

exports.onWebhook = async (type, ent) => {
  if (!ent) return;
  if (type === 'refund.processed') {
    await Refund.updateOne({ razorpayRefundId: ent.id, status: { $ne: 'failed' } }, { status: 'processed' });
  } else if (type === 'refund.failed') {
    const r = await Refund.findOneAndUpdate({ razorpayRefundId: ent.id, status: { $ne: 'failed' } }, { status: 'failed' });
    if (r) { await Payment.updateOne({ _id: r.paymentId }, { $inc: { refundedAmount: -r.amount } }); await syncStatus(r.paymentId); }
  }
};
