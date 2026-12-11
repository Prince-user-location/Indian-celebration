'use strict';
/* ==========================================================
   ZOD VALIDATION: har request ka data yahan se guzarta hai.
   - .strict(): extra field (role, status...) bheja to reject (mass-assignment se bachav)
   - sirf string: {"$gt": ""} jaisa NoSQL injection reject
   ========================================================== */
const { z } = require('zod');
const { AppError } = require('../lib/errors');

// 9876543210 / +91 98765-43210 / 09876543210  ->  +919876543210  (galat ho to null)
function normalizePhone(raw) {
    const s = String(raw == null ? '' : raw).trim();
    if (!/^\+?[\d\s\-().]+$/.test(s)) return null;
    let d = s.replace(/\D/g, '');
    if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
    else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
    return /^[6-9]\d{9}$/.test(d) ? '+91' + d : null;
}

const WEAK = new Set(['password', 'password1', 'password123', '12345678', '123456789', '1234567890', 'qwerty123', 'qwertyuiop', 'iloveyou', 'admin123', 'welcome123', 'abcd1234', 'abc12345']);

const name = z.string().trim()
    .min(2, 'Naam kam se kam 2 akshar ka ho')
    .max(60, 'Naam bahut lamba hai')
    .regex(/^[\p{L}][\p{L}\p{M}\s.'-]*$/u, 'Naam me sirf letters, space, . \' - chalte hain');
const email = z.string().trim().toLowerCase()
    .email('Sahi email daalo')
    .max(254, 'Email bahut lamba hai');
const phone = z.string()
    .transform(v => normalizePhone(v))
    .refine(v => v !== null, 'Sahi 10 ank ka Indian mobile number daalo (jaise 9876543210)');
const password = z.string()
    .min(8, 'Password kam se kam 8 akshar ka ho')
    .refine(v => Buffer.byteLength(v, 'utf8') <= 72, 'Password bahut lamba hai (max 72 bytes)')
    .refine(v => /[A-Za-z]/.test(v) && /\d/.test(v), 'Password me kam se kam ek letter aur ek number ho')
    .refine(v => !WEAK.has(v.toLowerCase()), 'Ye password bahut common hai, koi dusra chuno');
const loginPassword = z.string().min(1, 'Password daalo').max(200, 'Password bahut lamba hai');
const otp = z.string().trim().regex(/^\d{6}$/, 'OTP 6 ank ka hota hai');
const refreshToken = z.string().min(20, 'Refresh token galat hai').max(2048, 'Refresh token galat hai');

const schemas = {
    register: z.object({ name, email, phone, password }).strict(),
    sendEmailOtp: z.object({ email }).strict(),
    verifyEmailOtp: z.object({ email, otp }).strict(),
    sendPhoneOtp: z.object({ phone }).strict(),
    verifyPhoneOtp: z.object({ phone, otp: otp.optional(), idToken: z.string().min(50, 'idToken galat hai').max(8192, 'idToken galat hai').optional() }).strict()
        .refine(v => !!(v.otp || v.idToken), { message: 'OTP ya Firebase idToken bhejo', path: ['otp'] }),
    login: z.object({ email, password: loginPassword }).strict(),
    refresh: z.object({ refreshToken: refreshToken.optional() }).strict(),
    logout: z.object({ refreshToken: refreshToken.optional(), allDevices: z.boolean().optional() }).strict(),
    forgotPassword: z.object({ email }).strict(),
    resetPassword: z.object({ email, otp, newPassword: password }).strict()
};

function validate(schema) {
    return (req, res, next) => {
        const result = schema.safeParse(req.body === undefined || req.body === null ? {} : req.body);
        if (!result.success) {
            const issues = result.error.issues.map(i => ({ field: (i.path || []).join('.') || '(body)', message: i.message }));
            return next(new AppError('VALIDATION_ERROR', issues[0].message, 400, issues));
        }
        req.valid = result.data;
        next();
    };
}

module.exports = { schemas, validate, normalizePhone };
