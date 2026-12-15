const v = require('../validators/payment.validator');
const payment = require('../services/payment.service');
const refundSvc = require('../services/refund.service');
const webhook = require('../services/webhook.service');
const { AppError } = require('../middleware/error.middleware');

exports.create = async (req, res) => res.json(await payment.create(req.user, v.create.parse(req.body).orderId));
exports.verify = async (req, res) => res.json(await payment.verify(req.user, v.verify.parse(req.body)));
exports.status = async (req, res) => res.json(await payment.status(req.user, v.orderParam.parse(req.params).orderId));
exports.refund = async (req, res) => {
  const { paymentId } = v.refundParams.parse(req.params);
  const body = v.refundBody.parse(req.body || {});
  const key = v.idemKey.parse(req.get('idempotency-key'));
  const out = await refundSvc.refund(req.user, paymentId, body, key);
  if (out.replay) res.set('Idempotent-Replay', 'true');
  res.status(out.status).json(out.body);
};
exports.webhook = async (req, res) => {
  if (!Buffer.isBuffer(req.body)) throw new AppError(400, 'Bad body');
  res.json(await webhook.handle(req.body, req.get('x-razorpay-signature'), req.get('x-razorpay-event-id')));
};
