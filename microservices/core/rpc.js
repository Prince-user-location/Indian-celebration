'use strict';
/* ==========================================================
   RPC: service ko alag process me chalane ke liye.
   Server side: /internal/rpc/:method  (header x-service-key = INTERNAL_API_KEY)
   Client side: createRemoteClient() wahi methods deta hai jo local api me hain.
   ========================================================== */
const crypto = require('crypto');
const safeEqual = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

function createInternalRouter(express, api, methods, key) {
    const r = express.Router();
    r.use(express.json({ limit: '5mb' }));
    r.post('/rpc/:method', async (req, res) => {
        if (!key || !safeEqual(req.get('x-service-key') || '', key)) return res.status(401).json({ ok: false, error: 'unauthorized' });
        const m = req.params.method;
        if (!methods.includes(m) || typeof api[m] !== 'function') return res.status(404).json({ ok: false, error: 'unknown method' });
        try {
            const args = Array.isArray(req.body && req.body.args) ? req.body.args : [];
            res.json({ ok: true, result: await api[m](...args) });
        } catch (e) {
            res.status(e.status || 500).json({ ok: false, error: e.message, code: e.code, extra: e.extra });
        }
    });
    return r;
}

function createRemoteClient(baseUrl, key, methods, http) {
    const c = {};
    methods.forEach(m => {
        c[m] = async (...args) => {
            const r = await http.json(`${baseUrl.replace(/\/$/, '')}/internal/rpc/${m}`, { method: 'POST', headers: { 'x-service-key': key }, body: { args }, timeoutMs: 10000 });
            if (!r.data || r.data.ok !== true) {
                const { AppError } = require('./errors');
                throw new AppError((r.data && r.data.code) || 'REMOTE_ERROR', (r.data && r.data.error) || `Remote service error (${r.status})`, r.status >= 400 ? r.status : 502, r.data && r.data.extra);
            }
            return r.data.result;
        };
    });
    return c;
}
module.exports = { createInternalRouter, createRemoteClient, safeEqual };
