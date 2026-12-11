'use strict';
/* EMAIL SERVICE: Resend API. RESEND_API_KEY na ho to (sirf development me) email nahi jati, console me dikhta hai. */
const { AppError } = require('../lib/errors');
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
        const ttlMin = Math.round(config.otp.ttlSec / 60);
        const reset = purpose === 'password_reset';
        const subject = reset ? `${brand}: password reset OTP` : `${brand}: email verify karo`;
        const lead = reset ? 'Aapne password reset ke liye request ki hai.' : 'Aapka account banane ke liye email verify karna hai.';
        const text = `Namaste ${name},\n\n${lead}\nAapka OTP: ${otp}\nYe ${ttlMin} minute me expire ho jayega. Kisi ko ye OTP mat batana.\n\nAgar aapne request nahi ki to is email ko ignore karein.\n\n- ${brand}`;
        const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;border:1px solid #e3e6e6;border-radius:12px">
<h2 style="margin:0 0 12px;color:#0f1111">${esc(brand)}</h2>
<p>Namaste ${esc(name)},</p><p>${esc(lead)}</p>
<p style="font-size:34px;letter-spacing:8px;font-weight:700;margin:20px 0;color:#0f1111">${esc(otp)}</p>
<p>Ye OTP <b>${ttlMin} minute</b> me expire ho jayega. Kisi ko ye OTP mat batana.</p>
<p style="color:#565959;font-size:13px">Agar aapne request nahi ki to is email ko ignore karein.</p></div>`;
        return { subject, html, text };
    }

    async function sendOtp({ to, name, otp, purpose }) {
        if (!config.email.apiKey && !config.isProd) logger.warn(`[MOCK EMAIL] ${to} ka OTP: ${otp}`);   // sirf dev me
        return send(Object.assign({ to }, template({ name, otp, purpose })));
    }

    return { send, sendOtp };
}
module.exports = { createEmailService };
