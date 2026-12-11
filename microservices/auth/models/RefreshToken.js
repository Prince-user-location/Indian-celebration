'use strict';
/* Refresh tokens: token ka sirf SHA-256 hash save hota hai (database leak ho to bhi token kaam ka nahi). */
module.exports = function defineRefreshToken(mongoose) {
    if (mongoose.models && mongoose.models.RefreshToken) return mongoose.models.RefreshToken;
    const schema = new mongoose.Schema({
        jti: { type: String, required: true },
        userId: { type: String, required: true },
        tokenHash: { type: String, required: true },
        expiresAt: { type: Date, required: true },
        revokedAt: { type: Date, default: null },
        replacedBy: { type: String, default: null },
        ip: { type: String, default: '' },
        userAgent: { type: String, default: '' }
    }, { timestamps: { createdAt: true, updatedAt: false } });
    schema.index({ jti: 1 }, { unique: true });
    schema.index({ userId: 1, revokedAt: 1 });
    schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    return mongoose.model('RefreshToken', schema);
};
