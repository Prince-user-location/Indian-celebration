'use strict';
/* Users collection. Email aur phone par UNIQUE index: ek hi email/mobile se do account database hi nahi banne deta. */
module.exports = function defineUser(mongoose) {
    if (mongoose.models && mongoose.models.User) return mongoose.models.User;
    const schema = new mongoose.Schema({
        name: { type: String, required: true, trim: true, maxlength: 60 },
        email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
        phone: { type: String, required: true, trim: true },                  // +919876543210
        passwordHash: { type: String, required: true },                       // bcrypt hash (password kabhi save nahi hota)
        emailVerified: { type: Boolean, default: false },
        phoneVerified: { type: Boolean, default: false },
        emailVerifiedAt: { type: Date, default: null },
        phoneVerifiedAt: { type: Date, default: null },
        firebaseUid: { type: String, default: null },
        status: { type: String, enum: ['pending', 'active', 'blocked'], default: 'pending' },
        role: { type: String, enum: ['customer', 'admin'], default: 'customer' },
        failedLoginCount: { type: Number, default: 0 },
        lockUntil: { type: Date, default: null },
        lastLoginAt: { type: Date, default: null },
        activatedAt: { type: Date, default: null }
    }, { timestamps: true });
    schema.index({ email: 1 }, { unique: true });
    schema.index({ phone: 1 }, { unique: true });
    schema.index({ status: 1 });
    return mongoose.model('User', schema);
};
