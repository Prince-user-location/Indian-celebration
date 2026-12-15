const { Schema, model } = require('mongoose');
const { AppError } = require('../middleware/error.middleware');
const Key = model('IdempotencyKey', new Schema({
  key: { type: String, required: true, unique: true },
  done: { type: Boolean, default: false },
  status: Number, body: Schema.Types.Mixed,
  createdAt: { type: Date, default: Date.now, expires: 86400 },
}));
// Same key dobara aaye to purana jawab milta hai, kaam dobara nahi hota
async function run(scope, key, fn) {
  const id = `${scope}:${key}`;
  try { await Key.create({ key: id }); }
  catch (e) {
    if (e.code !== 11000) throw e;
    const old = await Key.findOne({ key: id });
    if (old && old.done) return { status: old.status, body: old.body, replay: true };
    throw new AppError(409, 'Same request already in progress');
  }
  try {
    const out = await fn();
    await Key.updateOne({ key: id }, { done: true, status: out.status, body: out.body });
    return out;
  } catch (e) { await Key.deleteOne({ key: id }); throw e; }
}
module.exports = { run };
