'use strict';
/* Bahari API calls (Razorpay, Resend, FCM, Google...) ke liye: timeout + retry + JSON.
   Services me `http` inject hota hai, isliye tests me nakli http lag sakta hai. */
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function json(url, opts = {}) {
    const { method = 'GET', headers = {}, body, timeoutMs = 8000, retries = 0, fetchImpl } = opts;
    const f = fetchImpl || global.fetch;
    if (!f) throw new Error('fetch available nahi hai (Node 18+ chahiye)');
    let lastErr;
    for (let attempt = 0; attempt <= retries; attempt++) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMs);
        try {
            const h = Object.assign({}, headers);
            let payload;
            if (body !== undefined) {
                if (typeof body === 'string' || Buffer.isBuffer(body)) payload = body;
                else {
                    payload = JSON.stringify(body);
                    if (!Object.keys(h).some(k => k.toLowerCase() === 'content-type')) h['Content-Type'] = 'application/json';
                }
            }
            const res = await f(url, { method, headers: h, body: payload, signal: ctrl.signal });
            const text = await res.text();
            let data = null;
            try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
            const out = { status: res.status, ok: res.ok, data, text, headers: res.headers };
            if (res.status >= 500 && attempt < retries) { lastErr = new Error('HTTP ' + res.status); await sleep(300 * (attempt + 1)); continue; }
            return out;
        } catch (e) {
            lastErr = e;
            if (attempt < retries) await sleep(300 * (attempt + 1));
        } finally {
            clearTimeout(timer);
        }
    }
    throw lastErr;
}
module.exports = { json };
