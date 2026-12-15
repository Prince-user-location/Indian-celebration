const { Schema, model } = require('mongoose');
module.exports = model('Payment', new Schema({
  orderId: { type: String, required: true, unique: true },
  userId: { type: String, required: true, index: true },
  amount: { type: Number, required: true }, // paise
  currency: { type: String, default: 'INR' },
  method: { type: String, default: 'razorpay' },
  razorpayOrderId: { type: String, unique: true, sparse: true },
  razorpayPaymentId: String,
  status: { type: String, enum: ['created', 'paid', 'partially_refunded', 'refunded'], default: 'created' },
  refundedAmount: { type: Number, default: 0 }, // paise
  paidAt: Date,
}, { timestamps: true }));
