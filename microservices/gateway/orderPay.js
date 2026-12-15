'use strict';
/* Online payment ke order routes (Order service banne tak server.js yahi kaam karta hai)
   Browser: POST /api/order/online  (login token chahiye, total DB ke daam se banta hai)
   Payment service: GET/POST /internal/orders/:id...  (x-internal-key chahiye) */
const crypto = require('crypto');
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();

function verifyJwt(token, secret) {
    try {
        const [h, p, s] = String(token).split('.');
        if (!h || !p || !s || !secret) return null;
        if (JSON.parse(Buffer.from(h, 'base64url').toString()).alg !== 'HS256') return null;
        const sig = crypto.createHmac('sha256', secret).update(h + '.' + p).digest();
        const given = Buffer.from(s, 'base64url');
        if (given.length !== sig.length || !crypto.timingSafeEqual(given, sig)) return null;
        const pl = JSON.parse(Buffer.from(p, 'base64url').toString());
        return pl.exp && pl.exp * 1000 > Date.now() ? pl : null;
    } catch (e) { return null; }
}

module.exports = function mountOrderPay(app, { Order, Product }) {
    const requireUser = (req, res, next) => {
        const [t, tok] = String(req.get('authorization') || '').split(' ');
        const pl = t === 'Bearer' ? verifyJwt(tok, process.env.JWT_ACCESS_SECRET) : null;
        if (!pl || !pl.sub) return res.status(401).json({ success: false, error: 'Login karo' });
        req.user = { id: String(pl.sub) };
        next();
    };
    const requireInternal = (req, res, next) => {
        const k = process.env.INTERNAL_API_KEY || '';
        if (!k || !crypto.timingSafeEqual(sha(k), sha(req.get('x-internal-key') || ''))) return res.status(403).json({ error: 'Forbidden' });
        next();
    };
    const bad = (res, code, error, extra) => res.status(code).json(Object.assign({ success: false, error }, extra));

    app.post('/api/order/online', requireUser, async (req, res) => {
        try {
            const items = Array.isArray(req.body.items) ? req.body.items.slice(0, 50) : [];
            const address = String(req.body.address || '').trim().slice(0, 500);
            if (!items.length || !address) return bad(res, 400, 'Cart ya address khali hai');
            if (!items.every((i) => /^[a-f0-9]{24}$/i.test(String(i && i._id)))) return bad(res, 400, 'Product galat hai');
            const prods = await Product.find({ _id: { $in: items.map((i) => String(i._id)) } });
            const byId = new Map(prods.map((p) => [String(p._id), p]));
            let total = 0;
            const lines = [];
            for (const it of items) {
                const p = byId.get(String(it._id));
                const qty = Math.floor(Number(it.qty));
                if (!p || !(qty >= 1 && qty <= 20)) return bad(res, 400, 'Product ya quantity galat hai');
                if (p.stock != null && p.stock < qty) return bad(res, 409, p.name + ': stock kam hai');
                total += p.price * qty;
                lines.push({ _id: String(p._id), name: p.name, price: p.price, oldPrice: p.oldPrice, imageUrl: p.imageUrl, category: p.category, qty });
            }
            total = Math.round(total * 100) / 100;
            if (!(total >= 1)) return bad(res, 400, 'Total galat hai');
            if (req.body.expectedTotal !== undefined && Math.abs(Number(req.body.expectedTotal) - total) > 0.5) {
                return bad(res, 409, 'Total badal gaya', { serverTotal: total });
            }
            const orderId = 'ORD-' + crypto.randomInt(100000, 1000000);
            await Order.create({
                id: orderId, user: String(req.body.user || req.user.id).slice(0, 100), userId: req.user.id,
                cart: JSON.stringify(lines), total, address, paymentMethod: 'razorpay',
                status: 'Awaiting Payment', paymentStatus: 'unpaid'
            });
            res.json({ success: true, orderId, total });
        } catch (e) { console.error('order/online:', e.message); bad(res, 500, 'Server error'); }
    });

    if (process.env.ENABLE_DEV_LOGIN === '1' && process.env.NODE_ENV !== 'production') {
        app.get('/dev/login', (req, res) => {
            if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) return res.status(403).end();
            const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
            const h = b64({ alg: 'HS256', typ: 'JWT' });
            const p = b64({ sub: 'u1', role: 'customer', exp: Math.floor(Date.now() / 1000) + 900 });
            const sig = crypto.createHmac('sha256', process.env.JWT_ACCESS_SECRET).update(h + '.' + p).digest('base64url');
            const sess = JSON.stringify({ accessToken: h + '.' + p + '.' + sig });
            const usr = JSON.stringify({ id: 'u1', name: 'Test User', email: 'test@example.com', phone: '9999999999' });
            const pid = /^[a-f0-9]{24}$/i.test(String(req.query.pid || '')) ? String(req.query.pid) : '';
            const cart = pid ? JSON.stringify([{ _id: pid, qty: 1, price: 1, name: 'TEST' }]) : '';
            const go = pid ? '/checkout.html' : '/';
            res.set('Cache-Control', 'no-store').type('html').send(
                '<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
                '<body style="font-family:sans-serif;padding:24px"><h3>Test login ho gaya (15 min)</h3><p>Aage ja rahe hain...</p>' +
                '<script>localStorage.setItem("ps_session",' + JSON.stringify(sess) + ');localStorage.setItem("currentUser",' + JSON.stringify(usr) + ');' +
                (cart ? 'localStorage.setItem("diwali_cart",' + JSON.stringify(cart) + ');' : '') +
                'setTimeout(function(){location.href=' + JSON.stringify(go) + '},900);</script></body>');
        });
    }

    app.get('/internal/orders/:id', requireInternal, async (req, res) => {
        try {
            const o = await Order.findOne({ id: String(req.params.id) });
            if (!o) return res.status(404).json({ error: 'Not found' });
            const status = o.paymentStatus === 'paid' ? 'paid' : (o.status === 'Awaiting Payment' ? 'pending_payment' : 'not_online');
            res.json({ id: o.id, userId: o.userId || '', amount: o.total, status });
        } catch (e) { res.status(500).json({ error: 'Server error' }); }
    });

    app.post('/internal/orders/:id/payment', requireInternal, async (req, res) => {
        try {
            const { status, paymentId } = req.body || {};
            if (status !== 'paid' || !/^pay_[A-Za-z0-9]+$/.test(String(paymentId))) return res.status(400).json({ error: 'Bad body' });
            const o = await Order.findOneAndUpdate({ id: String(req.params.id), paymentStatus: 'unpaid' },
                { paymentStatus: 'paid', status: 'Paid / Verified', razorpayPaymentId: String(paymentId) });
            if (o) { // pehli baar paid hua: stock ghatao
                for (const it of JSON.parse(o.cart || '[]')) await Product.findByIdAndUpdate(it._id, { $inc: { stock: -it.qty } });
            }
            res.json({ ok: true });
        } catch (e) { res.status(500).json({ error: 'Server error' }); }
    });
};
