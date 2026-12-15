const { z } = require('zod');
module.exports = {
  create: z.object({ orderId: z.string().trim().min(1).max(64) }),
  orderParam: z.object({ orderId: z.string().trim().min(1).max(64) }),
  verify: z.object({
    razorpay_order_id: z.string().regex(/^order_[A-Za-z0-9]+$/),
    razorpay_payment_id: z.string().regex(/^pay_[A-Za-z0-9]+$/),
    razorpay_signature: z.string().regex(/^[a-f0-9]{64}$/i),
  }),
  refundParams: z.object({ paymentId: z.string().regex(/^[a-f0-9]{24}$/i) }),
  refundBody: z.object({ amount: z.number().positive().max(1000000).optional(), reason: z.string().trim().max(200).optional() }),
  idemKey: z.string().regex(/^[\w-]{8,64}$/, 'Idempotency-Key header chahiye (8-64 chars)'),
};
