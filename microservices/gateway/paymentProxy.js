'use strict';
/* Browser -> /api/payments/* -> payment-service /payments/*  (webhook aur refund yahan se nahi jaate) */
const express = require('express');
const ALLOWED = [/^POST \/create$/, /^POST \/verify$/, /^GET \/order\/[\w-]{1,64}$/];

module.exports = function createPaymentProxy(opts = {}) {
    const baseUrl = String(opts.baseUrl || process.env.PAYMENT_SERVICE_URL || 'http://127.0.0.1:4003').replace(/\/$/, '');
    const router = express.Router();
    router.use(async (req, res) => {
        if (!ALLOWED.some((r) => r.test(req.method + ' ' + req.path))) return res.status(404).json({ message: 'Not found' });
        const headers = { accept: 'application/json', 'x-forwarded-for': req.ip || '' };
        if (req.get('authorization')) headers.authorization = req.get('authorization');
        const init = { method: req.method, headers, signal: AbortSignal.timeout(15000) };
        if (req.method !== 'GET') { headers['content-type'] = 'application/json'; init.body = JSON.stringify(req.body || {}); }
        try {
            const up = await fetch(baseUrl + '/payments' + req.path, init);
            res.status(up.status).set('Cache-Control', 'no-store').type('application/json').send(await up.text());
        } catch (e) { res.status(502).json({ message: 'Payment service band hai' }); }
    });
    return router;
};
