'use strict';
/* ==========================================================
   CONFIG: saari settings .env se. Kahin aur process.env mat padho.
   ========================================================== */
try { require('dotenv').config(); } catch (e) { /* dotenv nahi hai to bhi chalega (npm install dotenv) */ }
const crypto = require('crypto');

const num = (v, d) => { if (v === undefined || v === '') return d; const n = Number(v); return Number.isFinite(n) ? n : d; };
const bool = (v, d) => (v === undefined || v === '') ? d : /^(1|true|yes|on)$/i.test(String(v));
const list = v => String(v || '').split(',').map(s => s.trim()).filter(Boolean);
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

function load(env = process.env) {
    const isProd = env.NODE_ENV === 'production';
    const mult = num(env.RATE_LIMIT_MULTIPLIER, 1);
    const rl = (max, windowSec) => ({ max: Math.max(1, Math.round(max * mult)), windowSec });
    const generated = [];
    // Dev me secret na ho to har baar naya bana lete hain (restart par purane token chalna band). Production me nahi.
    const secret = name => { const v = env[name] || ''; if (v || isProd) return v; generated.push(name); return crypto.randomBytes(32).toString('hex'); };

    const cfg = {
        serviceName: 'auth-service',
        brandName: env.BRAND_NAME || 'Premsagar Shop',
        isProd,
        port: num(env.AUTH_PORT || env.PORT, 5001),
        mongoUri: env.MONGO_URI || '',
        dbName: env.AUTH_DB_NAME || 'diwali_auth',
        requirePhoneVerification: String(env.REQUIRE_PHONE_VERIFICATION || '').toLowerCase() === 'true',
        emailBrand: { logoUrl: env.EMAIL_LOGO_URL || '', bannerUrl: env.EMAIL_BANNER_URL || '', siteUrl: env.EMAIL_SITE_URL || '', supportEmail: env.EMAIL_SUPPORT || '', color: env.EMAIL_COLOR || '' },
        redisUrl: env.REDIS_URL || '',
        internalKey: env.INTERNAL_API_KEY || '',
        trustProxy: num(env.TRUST_PROXY, 1),
        allowedOrigins: list(env.ALLOWED_ORIGINS),

        jwt: {
            accessSecret: secret('JWT_ACCESS_SECRET'),
            refreshSecret: secret('JWT_REFRESH_SECRET'),
            accessTtlSec: num(env.ACCESS_TTL_SEC, 900),            // 15 minute
            refreshTtlSec: num(env.REFRESH_TTL_SEC, 604800),       // 7 din
            reuseGraceSec: num(env.REFRESH_REUSE_GRACE_SEC, 10),   // 2 tab ek saath refresh karein to logout na ho
            issuer: env.JWT_ISSUER || 'premsagar-auth'
        },

        otp: {
            ttlSec: num(env.OTP_TTL_SEC, 300),                     // 5 minute
            cooldownSec: num(env.OTP_COOLDOWN_SEC, 60),            // dobara bhejne se pehle 60 sec
            maxAttempts: num(env.OTP_MAX_ATTEMPTS, 5),             // 5 galat koshish
            length: 6,
            hmacSecret: secret('OTP_HMAC_SECRET')
        },

        // Mobile OTP: "firebase" = Firebase Phone Authentication (asli). "mock" = sirf development (OTP server console me dikhta hai)
        phone: {
            mode: (env.PHONE_OTP_MODE || (env.FIREBASE_PROJECT_ID ? 'firebase' : 'mock')).toLowerCase(),
            firebaseProjectId: env.FIREBASE_PROJECT_ID || '',
            maxAuthAgeSec: num(env.FIREBASE_MAX_AUTH_AGE_SEC, 600)
        },
        devEchoOtp: !isProd && bool(env.DEV_ECHO_OTP, false),      // true = API response me OTP bhi aayega (sirf testing)

        email: { apiKey: env.RESEND_API_KEY || '', from: env.EMAIL_FROM || 'Premsagar Shop <onboarding@resend.dev>' },

        password: { rounds: clamp(num(env.BCRYPT_ROUNDS, 12), 4, 15) },
        login: { maxFailures: num(env.MAX_LOGIN_FAILURES, 10), lockMinutes: num(env.LOGIN_LOCK_MINUTES, 15) },

        cookie: {
            name: 'refresh_token',
            path: env.COOKIE_PATH || '/api/auth',                  // browser ko jo path dikhta hai (gateway ke baad)
            secure: bool(env.COOKIE_SECURE, isProd),
            refreshInBody: bool(env.REFRESH_TOKEN_IN_BODY, !isProd)
        },

        adminEmails: list(env.ADMIN_EMAILS).map(s => s.toLowerCase()),

        rateLimits: {
            register:   rl(10, 3600),
            login:      rl(10, 900),
            loginEmail: rl(10, 900),
            sendOtp:    rl(10, 3600),
            verifyOtp:  rl(30, 900),
            forgot:     rl(10, 3600),
            reset:      rl(10, 3600),
            refresh:    rl(60, 900),
            me:         rl(300, 60)
        },
        generatedSecrets: generated
    };
    return cfg;
}

// Start par galat/khatarnak settings pakadta hai. errors = chalna nahi chahiye, warnings = dhyan do.
function validate(c) {
    const errors = [], warnings = [];
    if (!c.mongoUri) errors.push('MONGO_URI set nahi hai (MongoDB Atlas ka connection string).');
    if (!c.internalKey) (c.isProd ? errors : warnings).push('INTERNAL_API_KEY set nahi hai: service har request ko reject karegi.');
    if (c.generatedSecrets.length) warnings.push(`Dev me ye secrets khud ban gaye (restart par token invalid honge): ${c.generatedSecrets.join(', ')}. .env me daal do.`);
    if (!c.email.apiKey) warnings.push('RESEND_API_KEY nahi hai: email OTP nahi jayega (sirf console me dikhega).');
    if (c.email.apiKey && /onboarding@resend\.dev/.test(c.email.from)) warnings.push('EMAIL_FROM me onboarding@resend.dev hai: Resend sirf aapke apne account wale email par bhejta hai. Sabko bhejne ke liye apna domain verify karo.');
    if (!['firebase', 'mock'].includes(c.phone.mode)) errors.push('PHONE_OTP_MODE sirf "firebase" ya "mock" ho sakta hai.');
    if (c.phone.mode === 'firebase' && !c.phone.firebaseProjectId) errors.push('PHONE_OTP_MODE=firebase hai par FIREBASE_PROJECT_ID set nahi hai.');
    if (c.phone.mode === 'mock') (c.isProd ? errors : warnings).push('Mobile OTP mock mode me hai (asli SMS nahi jayega, OTP server console me dikhega). Production me firebase use karo.');
    if (c.isProd) {
        if (!c.jwt.accessSecret || c.jwt.accessSecret.length < 32) errors.push('JWT_ACCESS_SECRET kam se kam 32 akshar ka chahiye.');
        if (!c.jwt.refreshSecret || c.jwt.refreshSecret.length < 32) errors.push('JWT_REFRESH_SECRET kam se kam 32 akshar ka chahiye.');
        if (c.jwt.accessSecret && c.jwt.accessSecret === c.jwt.refreshSecret) errors.push('Access aur refresh secret alag alag hone chahiye.');
        if (!c.otp.hmacSecret || c.otp.hmacSecret.length < 32) errors.push('OTP_HMAC_SECRET kam se kam 32 akshar ka chahiye.');
        if (!c.email.apiKey) errors.push('Production me RESEND_API_KEY zaroori hai.');
        if (!c.cookie.secure) errors.push('Production me COOKIE_SECURE=true hona chahiye.');
        if (c.password.rounds < 10) errors.push('Production me BCRYPT_ROUNDS kam se kam 10 ho.');
    }
    return { errors, warnings };
}

module.exports = { load, validate };
