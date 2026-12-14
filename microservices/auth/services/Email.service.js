'use strict';
/* EMAIL SERVICE: Resend API. RESEND_API_KEY na ho to (sirf development me) email nahi jati, console me dikhta hai. */
const { AppError } = require('../lib/errors');
const { renderOtpEmail } = require('../lib/emailTemplate');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function createEmailService({ config, http, logger }) {
    const brand = config.brandName;

    async function send({ to, subject, html, text }) {
        if (!config.email.apiKey) {
            if (config.isProd) throw new AppError('EMAIL_NOT_CONFIGURED', 'Email service set nahi hai.', 503);
            logger.warn(`[MOCK EMAIL] RESEND_API_KEY nahi hai, email nahi gayi. to=${to} subject="${subject}"`);
            return { provider: 'mock' };
        }
        let r;
        try {
            r = await http.json('https://api.resend.com/emails', {
                method: 'POST', headers: { Authorization: `Bearer ${config.email.apiKey}` }, timeoutMs: 10000,
                body: { from: config.email.from, to: [to], subject, html, text }
            });
        } catch (e) {
            logger.error('Resend network error:', e.message);
            throw new AppError('EMAIL_SEND_FAILED', 'Email nahi bhej paye. Thodi der baad dobara try karo.', 502);
        }
        if (!r.ok) {
            const reason = r.data && (r.data.message || r.data.name) || ('HTTP ' + r.status);
            logger.error('Resend ne email reject ki:', r.status, reason);     // asli wajah yahan console me dikhegi
            throw new AppError('EMAIL_SEND_FAILED', 'Email nahi bhej paye. Thodi der baad dobara try karo.', 502,
                config.isProd ? undefined : { providerStatus: r.status, providerMessage: reason });
        }
        return { provider: 'resend', id: r.data && r.data.id };
    }

    function template({ name, otp, purpose }) {
        const brandOpts = Object.fromEntries(Object.entries(Object.assign({ brand }, config.emailBrand || {})).filter(([, v]) => v));
        return renderOtpEmail({ name, otp, purpose, ttlMin: Math.round(config.otp.ttlSec / 60), brand: brandOpts });
    }

    async function sendOtp({ to, name, otp, purpose }) {
        if (!config.email.apiKey && !config.isProd) logger.warn(`[MOCK EMAIL] ${to} ka OTP: ${otp}`);   // sirf dev me
        return send(Object.assign({ to }, template({ name, otp, purpose })));
    }

    return { send, sendOtp };
}
module.exports = { createEmailService };
