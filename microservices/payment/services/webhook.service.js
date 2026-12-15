const Payment = require('../models/payment');
const WebhookEvent = require('../models/webhook-event');
const Transaction = require('../models/transaction');
const verification = require('./verification.service');
const paymentSvc = require('./payment.service');
const refundSvc = require('./refund.service');
const log = require('../lib/logger');
const { AppError } = require('../middleware/error.middleware');

async function process(event) {
  const ent = event.payload && event.payload.payment && event.payload.payment.entity;
  switch (event.event) {
    case 'payment.captured':
    case 'order.paid': {
      if (!ent) return;
      const p = await Payment.findOne({ razorpayOrderId: ent.order_id });
      if (!p) { log.warn('webhook: payment not found', { order: ent.order_id }); return; }
      if (ent.amount !== p.amount) { log.error('webhook: amount mismatch', { order: ent.order_id }); return; }
      await paymentSvc.markPaid({ _id: p._id }, ent.id, 'webhook');
      return;
    }
    case 'payment.failed': {
      if (!ent) return;
      const p = await Payment.findOne({ razorpayOrderId: ent.order_id });
      if (p) await Transaction.create({ paymentId: p._id, type: 'payment_failed', razorpayPaymentId: ent.id, meta: { code: ent.error_code } });
      return;
    }
    case 'refund.processed':
    case 'refund.failed':
      return refundSvc.onWebhook(event.event, event.payload && event.payload.refund && event.payload.refund.entity);
    default:
  }
}

exports.handle = async (rawBody, signature, eventId) => {
  if (!verification.verifyWebhookSignature(rawBody, signature)) throw new AppError(400, 'Invalid signature');
  if (!eventId) throw new AppError(400, 'Missing event id');
  let event;
  try { event = JSON.parse(rawBody.toString('utf8')); } catch (e) { throw new AppError(400, 'Bad payload'); }
  try { await WebhookEvent.create({ eventId, type: event.event }); }
  catch (e) { if (e.code === 11000) return { duplicate: true }; throw e; }
  try { await process(event); }
  catch (e) { await WebhookEvent.deleteOne({ eventId }); throw e; } // fail hua to Razorpay dobara bhejega
  return { ok: true };
};
