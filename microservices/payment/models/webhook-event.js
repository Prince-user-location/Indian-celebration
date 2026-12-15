const { Schema, model } = require('mongoose');
module.exports = model('WebhookEvent', new Schema({
  eventId: { type: String, required: true, unique: true },
  type: String,
  createdAt: { type: Date, default: Date.now, expires: 30 * 86400 },
}));
