'use strict';
/* ==========================================================
   CONFIG: saari settings .env se. Kahin aur process.env mat padho.
   ========================================================== */
const num = (v, d) => { if (v === undefined || v === '') return d; const n = Number(v); return Number.isFinite(n) ? n : d; };
const bool = (v, d) => (v === undefined || v === '') ? d : /^(1|true|yes|on)$/i.test(String(v));
const list = v => String(v || '').split(',').map(s => s.trim()).filter(Boolean);
function parseJson(v, d) {
    if (!v) return d;
    try { return JSON.parse(v); } catch (e) { /* base64 bhi chalega */ }
    try { return JSON.parse(Buffer.from(String(v), 'base64').toString('utf8')); } catch (e) { return d; }
}

function load(env = process.env) {
    return {
        env: env.NODE_ENV || 'development',
        isProd: env.NODE_ENV === 'production',
        port: num(env.PORT, 5000),

        // Database (MongoDB Atlas) + Cache (Redis free)
        mongoUri: env.MONGO_URI || '',
        redisUrl: env.REDIS_URL || '',

        // Gateway
        adminKey: env.ADMIN_KEY || '',
        internalKey: env.INTERNAL_API_KEY || '',
        protectAdminRoutes: bool(env.PROTECT_ADMIN_ROUTES, false),      // true = purane /api/admin/* ke liye bhi key chahiye
        authRequiredForOrders: bool(env.AUTH_REQUIRED_FOR_ORDERS, false),
        legacyPublicOrders: bool(env.LEGACY_PUBLIC_ORDERS, true),        // false = GET /api/orders sirf admin
        serviceUrls: parseJson(env.SERVICE_URLS, {}),                    // {"catalog":"http://..."} = us service ko alag process me chalao

        pricing: {                                                       // shop-config.js jaisa hi rakho
            deliveryFee: num(env.DELIVERY_FEE, 40),
            freeDeliveryAbove: num(env.FREE_DELIVERY_ABOVE, 0),
            marketplaceFee: num(env.MARKETPLACE_FEE, 0),
            deliveryDays: num(env.DELIVERY_DAYS, 3),
            enforceServerTotal: bool(env.ENFORCE_SERVER_TOTAL, false)
        },

        cloudinary: { cloudName: env.CLOUDINARY_CLOUD_NAME || '', apiKey: env.CLOUDINARY_API_KEY || '', apiSecret: env.CLOUDINARY_API_SECRET || '' },

        razorpay: { keyId: env.RAZORPAY_KEY_ID || '', keySecret: env.RAZORPAY_KEY_SECRET || '', webhookSecret: env.RAZORPAY_WEBHOOK_SECRET || '' },

        firebase: {
            projectId: env.FIREBASE_PROJECT_ID || '',
            apiKey: env.FIREBASE_API_KEY || '',
            authDomain: env.FIREBASE_AUTH_DOMAIN || '',
            appId: env.FIREBASE_APP_ID || '',
            messagingSenderId: env.FIREBASE_MESSAGING_SENDER_ID || '',
            vapidKey: env.FIREBASE_VAPID_KEY || '',
            serviceAccount: parseJson(env.FIREBASE_SERVICE_ACCOUNT, null)    // FCM push ke liye (JSON ya base64)
        },
        auth: { devMode: bool(env.AUTH_DEV_MODE, false), adminUids: list(env.ADMIN_UIDS), adminEmails: list(env.ADMIN_EMAILS).map(s => s.toLowerCase()) },

        email: { apiKey: env.RESEND_API_KEY || '', from: env.EMAIL_FROM || 'Indian Celebration <onboarding@resend.dev>' },

        maps: { serverKey: env.GOOGLE_MAPS_SERVER_KEY || '', browserKey: env.GOOGLE_MAPS_BROWSER_KEY || '', dailyCap: num(env.MAPS_DAILY_CAP, 300) },

        courier: { provider: 'mock', speed: num(env.MOCK_COURIER_SPEED, 1), hubs: parseJson(env.COURIER_HUBS, []) }
    };
}

// Start par har service ka haal: kaun asli hai, kaun mock
function describe(c, cacheKind) {
    const rz = c.razorpay.keyId;
    return [
        ['Database (MongoDB Atlas)', c.mongoUri ? 'ok' : 'MONGO_URI nahi hai'],
        ['Cache (Redis)', c.redisUrl ? (cacheKind === 'redis' ? 'ok (Redis)' : 'REDIS_URL hai par connect nahi hua: memory cache chal raha hai') : 'memory cache (REDIS_URL nahi hai)'],
        ['Images/Videos (Cloudinary)', c.cloudinary.cloudName ? 'ok' : 'set nahi hai: upload nahi chalega'],
        ['Payment (Razorpay)', !rz ? 'set nahi hai: online payment band' : rz.startsWith('rzp_test_') ? 'TEST mode ok' : 'WARNING: live key lagi hai, test key use karo'],
        ['Authentication (Firebase Auth)', c.firebase.projectId ? 'ok' : (c.auth.devMode && !c.isProd ? 'DEV mode (sirf testing)' : 'FIREBASE_PROJECT_ID nahi hai: login verify nahi hoga')],
        ['Push (Firebase FCM)', c.firebase.serviceAccount ? 'ok' : 'mock (FIREBASE_SERVICE_ACCOUNT nahi hai)'],
        ['Email (Resend)', c.email.apiKey ? 'ok' : 'mock (RESEND_API_KEY nahi hai)'],
        ['SMS', 'mock (development)'],
        ['WhatsApp', 'mock (development)'],
        ['Courier', 'mock courier'],
        ['Maps (Google)', c.maps.serverKey ? `ok (roz ki limit ${c.maps.dailyCap})` : 'set nahi hai'],
        ['Admin key', c.adminKey ? 'ok' : 'ADMIN_KEY nahi hai: admin endpoints band']
    ];
}

module.exports = { load, describe, num, bool, list, parseJson };
