const { Schema, model } = require('mongoose');
module.exports = model('Refund', new Schema({
  paymentId: { type: Schema.Types.ObjectId, required: true, index: true },
  razorpayRefundId: { type: String, index: true },
  amount: Number, reason: String,
  status: { type: String, enum: ['pending', 'processed', 'failed'], default: 'pending' },
  requestedBy: String, idempotencyKey: String,
}, { timestamps: true }));
