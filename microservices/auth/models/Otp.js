'use strict';
/* OTP / verification session. Code kabhi plain nahi: sirf HMAC hash. (purpose + target) par UNIQUE: ek target ka ek hi live OTP. */
module.exports = function defineOtp(mongoose) {
    if (mongoose.models && mongoose.models.Otp) return mongoose.models.Otp;
    const schema = new mongoose.Schema({
        purpose: { type: String, required: true, enum: ['email_verify', 'phone_verify', 'password_reset'] },
        target: { type: String, required: true },                // email ya phone
        userId: { type: String, required: true },
        codeHash: { type: String, default: '' },                 // firebase mode me khali
        attempts: { type: Number, default: 0 },
        consumed: { type: Boolean, default: false },
        lastSentAt: { type: Date, required: true },
        expiresAt: { type: Date, required: true }
    }, { timestamps: { createdAt: true, updatedAt: false } });
    schema.index({ purpose: 1, target: 1 }, { unique: true });
    schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });   // expire hote hi MongoDB apne aap hata deta hai
    return mongoose.model('Otp', schema);
};
