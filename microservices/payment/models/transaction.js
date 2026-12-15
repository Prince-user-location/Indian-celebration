const { Schema, model } = require('mongoose');
module.exports = model('Transaction', new Schema({
  paymentId: { type: Schema.Types.ObjectId, index: true },
  type: String, amount: Number, razorpayPaymentId: String, meta: Schema.Types.Mixed,
}, { timestamps: { createdAt: true, updatedAt: false } }));
