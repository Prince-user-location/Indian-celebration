'use strict';
/* ==========================================================
   SMART SERVER (Node) - Amazon/Flipkart jaise systems ke halke versions

   1) listingQuality   : product listing ka quality score 0-100 (LQS)
   2) forecastDemand   : bikri ka andaza + kab/kitna maal mangwana hai
   3) suggestPrice     : price badalne ka SUJHAV (apne aap nahi badalta)
   4) moderateReview   : nakli/spam review pakadna (admin ke liye hold/flag)
   5) rankReviews      : top reviews upar
   6) scoreOrderRisk   : order me fraud/return ka risk (verify/hold, kabhi auto-block nahi)
   7) classifyAddress  : Indian address se pincode, zone, landmark, locality nikalna
   8) createRouter     : in sab ke admin endpoints (/api/algo/...)

   Koi extra npm package nahi chahiye.
   ========================================================== */

const DAY = 86400000;
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const words = s => String(s || '').toLowerCase().match(/[a-z0-9\u0900-\u097f]+/g) || [];

/* ---------------- 1) Listing Quality Score ---------------- */
function listingQuality(p) {
    const issues = [];
    let score = 0;

    const name = String(p.name || '').trim();
    if (name.length >= 25 && name.length <= 110) score += 15;
    else if (name.length >= 12) { score += 8; issues.push('Title ki lambai 25-110 akshar rakho (brand + type + khaas baat).'); }
    else issues.push('Title bahut chhota hai.');
    const letters = name.replace(/[^A-Za-z]/g, '');
    if (letters.length > 8 && name === name.toUpperCase()) { score -= 5; issues.push('Title poora CAPITAL me hai, normal likho.'); }
    const freq = {};
    words(name).forEach(w => { freq[w] = (freq[w] || 0) + 1; });
    if (Object.values(freq).some(v => v >= 3)) { score -= 5; issues.push('Title me ek hi shabd baar-baar hai (keyword stuffing).'); }

    const imgs = [p.imageUrl].concat(Array.isArray(p.additionalImages) ? p.additionalImages : []).filter(Boolean).length;
    if (imgs >= 4) score += 20;
    else if (imgs >= 2) { score += 14; issues.push('4+ images daalo (alag angle, use, packaging).'); }
    else if (imgs === 1) { score += 8; issues.push('Sirf 1 image hai, aur images daalo.'); }
    else issues.push('Product image nahi hai.');

    const dlen = String(p.description || '').trim().length;
    if (dlen >= 150) score += 20;
    else if (dlen >= 50) { score += 10; issues.push('Description 150+ akshar ka rakho.'); }
    else issues.push('Description bahut chhota ya khali hai.');

    const hasSpecs = (p.specs && (Array.isArray(p.specs) ? p.specs.length : Object.keys(p.specs).length)) ||
        (Array.isArray(p.highlights) && p.highlights.length);
    if (hasSpecs) score += 10; else issues.push('Specs ya highlights daalo.');

    const price = Number(p.price) || 0, mrp = Number(p.oldPrice) || 0;
    if (price > 0) score += 5; else issues.push('Price nahi hai.');
    if (mrp > price && price > 0) {
        const d = (mrp - price) / mrp * 100;
        if (d >= 5 && d <= 70) score += 10;
        else if (d > 70) { score += 3; issues.push('Discount 70% se zyada hai, customer ko shaq ho sakta hai.'); }
        else { score += 3; }
    } else issues.push('M.R.P. (oldPrice) daalo taaki discount dikhe.');

    if (p.category) score += 5; else issues.push('Category set nahi hai.');
    if (p.brand) score += 5; else issues.push('Brand naam daalo.');
    if (p.stock == null || Number(p.stock) > 0) score += 10; else issues.push('Stock 0 hai, search me neeche jayega.');

    score = clamp(Math.round(score), 0, 100);
    const grade = score >= 80 ? 'A' : score >= 60 ? 'B' : score >= 40 ? 'C' : 'D';
    return { score, grade, issues };
}

/* ---------------- order helpers (schema thoda alag ho to chalega) ---------------- */
const orderDate = o => new Date(o.createdAt || o.date || o.orderDate || Date.now());
const orderItems = o => Array.isArray(o.items) ? o.items : (Array.isArray(o.products) ? o.products : []);
const itemId = it => String(it.productId || it._id || it.id || (it.product && (it.product._id || it.product)) || '');
const itemQty = it => Number(it.qty || it.quantity || 1);
const isCancelled = o => /cancel/i.test(String(o.status || ''));

// Pichhle `days` din ki roz ki bikri (purana -> naya)
function buildDailySales(orders, productId, days, now) {
    days = days || 30;
    now = now ? new Date(now) : new Date();
    const end = new Date(now); end.setHours(23, 59, 59, 999);
    const start = end.getTime() - days * DAY + 1;
    const arr = new Array(days).fill(0);
    (orders || []).forEach(o => {
        if (isCancelled(o)) return;
        const t = orderDate(o).getTime();
        if (t < start || t > end.getTime()) return;
        const idx = Math.min(days - 1, Math.floor((t - start) / DAY));
        orderItems(o).forEach(it => { if (itemId(it) === String(productId)) arr[idx] += itemQty(it); });
    });
    return arr;
}

/* ---------------- 2) Demand forecast ---------------- */
function forecastDemand(daily, opts) {
    opts = opts || {};
    const horizon = opts.horizon || 14;
    const leadTime = opts.leadTimeDays || 5;
    const uplift = opts.uplift || 1;            // festival me 1.3 jaisa daal sakte ho
    const stock = opts.stock == null ? null : Number(opts.stock);
    const n = daily.length;
    const sum = daily.reduce((a, b) => a + b, 0);

    if (!n || sum === 0) {
        return { avgDaily: 0, forecast: new Array(horizon).fill(0), daysOfCover: null, reorderQty: 0, reorderNow: false, confidence: 'low', note: 'Bikri ka data nahi mila.' };
    }
    // exponential smoothing
    let level = daily[0];
    const alpha = 0.3;
    for (let i = 1; i < n; i++) level = alpha * daily[i] + (1 - alpha) * level;
    // pichhle <=14 din ka trend (least squares), halka kiya hua
    const m = Math.min(14, n);
    const ys = daily.slice(-m);
    const xm = (m - 1) / 2, ym = ys.reduce((a, b) => a + b, 0) / m;
    let num = 0, den = 0;
    ys.forEach((y, i) => { num += (i - xm) * (y - ym); den += (i - xm) * (i - xm); });
    const slope = den ? num / den : 0;
    const trend = clamp(slope, -level * 0.1, level * 0.1) * 0.5;

    const forecast = [];
    for (let i = 1; i <= horizon; i++) forecast.push(Math.max(0, +(((level + trend * i) * uplift)).toFixed(2)));
    const avgDaily = +(forecast.reduce((a, b) => a + b, 0) / horizon).toFixed(2);

    let daysOfCover = null, reorderQty = 0, reorderNow = false;
    if (stock != null) {
        daysOfCover = avgDaily > 0 ? +(stock / avgDaily).toFixed(1) : null;
        reorderQty = Math.max(0, Math.ceil(avgDaily * (leadTime + horizon) * 1.3 - stock));   // 30% safety
        reorderNow = daysOfCover != null && daysOfCover <= leadTime + 3;
    }
    const confidence = (n >= 21 && sum >= 20) ? 'high' : (n >= 7 && sum >= 5) ? 'medium' : 'low';
    return { avgDaily, forecast, daysOfCover, reorderQty, reorderNow, confidence };
}

/* ---------------- 3) Price suggestion (auto-apply NAHI) ---------------- */
function suggestPrice(p, stats) {
    stats = stats || {};
    const price = Number(p.price) || 0;
    const mrp = Number(p.oldPrice) || price;
    const { avgDaily = 0, daysOfCover = null, orders7 = 0, views7 = null } = stats;
    const reasons = [];
    let change = 0;

    if (daysOfCover != null && daysOfCover <= 5 && avgDaily >= 1) { change += 0.04; reasons.push('Demand achhi hai aur stock 5 din se kam ka bacha hai.'); }
    if (daysOfCover != null && daysOfCover >= 45 && avgDaily < 1) { change -= 0.06; reasons.push('Stock bahut hai aur bikri dheemi hai.'); }
    if (views7 != null && views7 >= 50) {
        const conv = orders7 / views7;
        if (conv < 0.01) { change -= 0.04; reasons.push('Views bahut hain par orders bahut kam.'); }
        else if (conv > 0.08) { change += 0.03; reasons.push('Conversion bahut achha hai.'); }
    }
    change = clamp(change, -0.10, 0.10);
    let suggested = Math.round(price * (1 + change));
    const cost = Number(p.costPrice) || 0;
    const floor = cost ? Math.ceil(cost * 1.05) : Math.ceil(price * 0.85);   // cost se 5% upar se neeche nahi
    if (change < 0) {
        suggested = Math.max(suggested, floor);          // floor se neeche nahi
        if (suggested >= price) {                        // floor ki wajah se cut mumkin nahi
            suggested = price;
            reasons.push('Margin bachane ke liye price kam nahi kar sakte (cost ke bahut paas hai).');
        }
    } else if (change > 0) {
        suggested = Math.min(suggested, Math.max(mrp, price));   // M.R.P. se upar nahi
    }
    return {
        current: price, suggested,
        changePct: price ? +(((suggested - price) / price) * 100).toFixed(1) : 0,
        reasons: reasons.length ? reasons : ['Abhi price badalne ki zaroorat nahi.'],
        autoApply: false          // price sirf admin ki manzoori se badle; har customer ko ek hi price
    };
}

/* ---------------- 4) Review moderation ---------------- */
const POS = ['accha', 'acha', 'achha', 'mast', 'badhiya', 'badiya', 'zabardast', 'shandar', 'best', 'good', 'great', 'nice', 'excellent', 'love', 'perfect', 'recommend', 'happy', 'satisfied', 'awesome', 'amazing', 'quality', 'paisa vasool'];
const NEG = ['bekar', 'bakwas', 'kharab', 'ghatiya', 'worst', 'bad', 'poor', 'waste', 'fake', 'fraud', 'cheat', 'late', 'damaged', 'broken', 'toota', 'disappointed', 'useless', 'faltu', 'refund'];
const NEGATORS = ['not', 'nahi', 'nahin', 'never', 'na', 'no'];
const PROMO = ['whatsapp', 'telegram', 'call me', 'contact me', 'free gift', 'click here', 'follow me', 'dm me', 'offer link'];

function sentiment(text) {
    const t = words(text);
    let s = 0, c = 0;
    for (let i = 0; i < t.length; i++) {
        const bigram = t[i] + ' ' + (t[i + 1] || '');
        const isPos = POS.includes(t[i]) || POS.includes(bigram);
        const isNeg = NEG.includes(t[i]);
        if (!isPos && !isNeg) continue;
        const negated = t.slice(Math.max(0, i - 2), i).some(w => NEGATORS.includes(w));
        let v = isPos ? 1 : -1;
        if (negated) v = -v;
        s += v; c++;
    }
    return c ? clamp(s / c, -1, 1) : 0;
}

function jaccardText(a, b) {
    const A = new Set(words(a)), B = new Set(words(b));
    if (!A.size || !B.size) return 0;
    let inter = 0; A.forEach(x => { if (B.has(x)) inter++; });
    return inter / (A.size + B.size - inter);
}

// review: {text, rating}   ctx: {previousTexts[], reviewsByUserLastDay, hasPurchased, bannedWords[]}
function moderateReview(review, ctx) {
    ctx = ctx || {};
    const text = String(review.text || '').trim();
    const flags = [];
    let risk = 0;
    const add = (pts, why) => { risk += pts; flags.push(why); };

    if (text.length < 5) add(25, 'Bahut chhota review');
    if (/(.)\1{4,}/.test(text)) add(15, 'Ek akshar baar-baar (goooood)');
    const letters = text.replace(/[^A-Za-z]/g, '');
    if (letters.length >= 10 && letters === letters.toUpperCase()) add(10, 'Poora CAPITAL me');
    if (/https?:\/\/|www\.|\.com\b|\.in\b|@[a-z0-9_]+\.[a-z]{2,}/i.test(text)) add(40, 'Link ya email hai');
    if (/(\+?91[\s-]?)?[6-9]\d{9}/.test(text.replace(/[\s-]/g, ''))) add(40, 'Phone number hai');
    if (PROMO.some(w => text.toLowerCase().includes(w))) add(35, 'Promotion jaisi baatein');
    if ((ctx.bannedWords || []).some(w => w && text.toLowerCase().includes(String(w).toLowerCase()))) add(40, 'Banned shabd');
    if ((ctx.previousTexts || []).some(t => jaccardText(t, text) >= 0.8)) add(35, 'Pehle jaisa hi review (duplicate)');
    if ((ctx.reviewsByUserLastDay || 0) >= 3) add(25, 'Ek din me bahut saare reviews');
    if (ctx.hasPurchased === false) add(15, 'Is product ka kharidar verify nahi hua');

    const sent = sentiment(text);
    const rating = Number(review.rating) || 0;
    if (rating >= 4 && sent <= -0.5) add(20, 'Rating achhi par text negative');
    if (rating && rating <= 2 && sent >= 0.5) add(20, 'Rating kharab par text positive');

    risk = clamp(Math.round(risk), 0, 100);
    // Kabhi apne aap delete nahi: sirf admin ke liye hold/flag
    const verdict = risk >= 60 ? 'hold' : risk >= 30 ? 'flag' : 'ok';
    return { risk, verdict, flags, sentiment: +sent.toFixed(2) };
}

// Top reviews upar: verified + lamba/madadgaar + recent, risk wale neeche
function rankReviews(reviews, now) {
    now = now || Date.now();
    return (reviews || []).map(r => {
        const age = (now - new Date(r.createdAt || now).getTime()) / DAY;
        const mod = moderateReview(r, { hasPurchased: r.verified });
        let s = (r.verified ? 3 : 0) + Math.min(String(r.text || '').length, 300) / 100 +
            (Number(r.helpful) || 0) * 0.5 + (r.imageUrl ? 1 : 0) + Math.max(0, 2 - age / 60) - mod.risk / 25;
        return Object.assign({}, r, { _rank: +s.toFixed(2), _risk: mod.risk });
    }).sort((a, b) => b._rank - a._rank);
}

/* ---------------- 7) Address parsing (India) ---------------- */
const PIN_ZONES = {
    1: 'Delhi, Haryana, Punjab, Himachal, J&K, Chandigarh',
    2: 'Uttar Pradesh, Uttarakhand',
    3: 'Rajasthan, Gujarat, Daman & Diu, Dadra & Nagar Haveli',
    4: 'Maharashtra, Goa, Madhya Pradesh, Chhattisgarh',
    5: 'Andhra Pradesh, Telangana, Karnataka',
    6: 'Kerala, Tamil Nadu, Puducherry, Lakshadweep',
    7: 'West Bengal, Odisha, North-East, Andaman & Nicobar',
    8: 'Bihar, Jharkhand',
    9: 'Army Postal Service'
};
const ABBR = [
    [/\bopp\.?\b/g, 'opposite'], [/\bnr\.?\b/g, 'near'], [/\brd\.?\b/g, 'road'], [/\bvill?\.?\b/g, 'village'],
    [/\bdist\.?\b/g, 'district'], [/\bh\.?\s?no\.?\b/g, 'house no'], [/\bbldg\.?\b/g, 'building'],
    [/\bapt\.?\b/g, 'apartment'], [/\bsec\.?\b/g, 'sector'], [/\bp\.?o\.?\b/g, 'post office'], [/\bp\.?s\.?\b/g, 'police station']
];
const LOCALITY_WORDS = ['gali', 'mohalla', 'chowk', 'bazar', 'bazaar', 'colony', 'nagar', 'vihar', 'road', 'marg', 'ward', 'gaon', 'gram', 'sector', 'block', 'tola', 'basti', 'patti', 'market'];

// config.hubs = [{ name:'Bhagalpur Hub', pinPrefixes:['812','813'] }]
function classifyAddress(text, config) {
    config = config || {};
    const raw = String(text || '').slice(0, 500);
    let t = raw.toLowerCase().replace(/\s+/g, ' ').trim();
    ABBR.forEach(([re, rep]) => { t = t.replace(re, rep); });

    const pins = t.match(/\b[1-9]\d{5}\b/g);
    const pincode = pins ? pins[pins.length - 1] : null;
    const zone = pincode ? PIN_ZONES[pincode[0]] : null;

    let landmark = null;
    let m = t.match(/\b(?:near|opposite|behind|beside|landmark|adjacent to)\b[:\s-]*([^,;\n]+)/);
    if (m) landmark = m[1].trim();
    if (!landmark) {
        m = t.match(/([^,;\n]+?)\s+(?:ke paas|ke pass|ke samne|ke saamne|ke pichhe|ke piche)\b/);
        if (m) landmark = m[1].trim();
    }
    const hm = t.match(/\b(?:house no|house|flat|plot|room)\s*(?:no\.?)?\s*[:\-]?\s*([a-z0-9\/\-]+)/);
    const house = hm ? hm[1] : null;

    const locRe = new RegExp('([a-z0-9]+(?:\\s[a-z0-9]+)?)\\s+(' + LOCALITY_WORDS.join('|') + ')\\b', 'g');
    const localityHints = [];
    let lm;
    while ((lm = locRe.exec(t)) !== null) localityHints.push((lm[1] + ' ' + lm[2]).trim());

    let hub = null;
    if (pincode && Array.isArray(config.hubs)) {
        let best = 0;
        config.hubs.forEach(h => (h.pinPrefixes || []).forEach(pre => {
            if (pincode.startsWith(pre) && pre.length > best) { best = pre.length; hub = h.name; }
        }));
    }

    let confidence = 0;
    const missing = [];
    if (pincode) confidence += 40; else missing.push('6 ankon ka pincode');
    if (house) confidence += 15; else missing.push('house/flat number');
    if (landmark) confidence += 15; else missing.push('landmark (near / ke paas)');
    if (localityHints.length) confidence += 20; else missing.push('mohalla/colony/nagar ka naam');
    if (t.length >= 25) confidence += 10;

    return { normalized: t, pincode, zone, house, landmark, localityHints, hub, confidence, missing };
}

/* ---------------- 6) Order risk (verify/hold; auto-block nahi) ---------------- */
// order: {total, paymentMethod, address, items[], phone}
// history: {orders[], accountAgeDays, failedPayments}
function scoreOrderRisk(order, history, config) {
    history = history || {};
    let score = 0;
    const reasons = [];
    const add = (pts, why) => { score += pts; reasons.push(why); };

    const total = Number(order.total || order.amount || 0);
    const cod = /cod|cash/.test(String(order.paymentMethod || order.payment || '').toLowerCase());
    const past = Array.isArray(history.orders) ? history.orders : [];
    const now = Date.now();

    const delivered = past.filter(o => /deliver/i.test(o.status || '')).length;
    const returned = past.filter(o => /return|rto|refund/i.test(o.status || '')).length;
    if (delivered + returned >= 3) {
        const rate = returned / (delivered + returned);
        if (rate >= 0.5) add(35, 'Pehle ke 50%+ orders return hue');
        else if (rate >= 0.3) add(20, 'Pehle ke 30%+ orders return hue');
    }
    if (cod && total >= 3000 && past.length === 0) add(25, 'Naya customer + COD + ₹3000 se upar');
    else if (cod && total >= 8000) add(15, 'COD me bahut bada order');
    if (history.accountAgeDays != null && history.accountAgeDays < 1 && total >= 2000) add(15, 'Bilkul naya account + bada order');
    if (past.filter(o => now - orderDate(o).getTime() < 3600000).length >= 3) add(25, 'Ek ghante me 3+ orders');
    if ((history.failedPayments || 0) >= 3) add(20, 'Payment baar-baar fail hua');
    const maxQty = Math.max(0, ...orderItems(order).map(itemQty));
    if (maxQty >= 10) add(15, 'Ek item ki 10+ quantity');

    const addr = classifyAddress(typeof order.address === 'string' ? order.address : JSON.stringify(order.address || ''), config);
    if (!addr.pincode) add(15, 'Address me pincode nahi');
    if (addr.confidence < 40) add(10, 'Address adhura lag raha hai');
    const phone = String(order.phone || '').replace(/\D/g, '').slice(-10);
    if (phone && !/^[6-9]\d{9}$/.test(phone)) add(20, 'Phone number ka format galat');
    else if (phone && /(\d)\1{5,}/.test(phone)) add(10, 'Phone number me ek ank baar-baar');

    score = clamp(score, 0, 100);
    const level = score >= 60 ? 'high' : score >= 30 ? 'medium' : 'low';
    // 'hold' = dispatch se pehle khud check karo; 'verify' = call/WhatsApp se confirm
    const action = level === 'high' ? 'hold' : level === 'medium' ? 'verify' : 'allow';
    return { score, level, action, reasons, address: addr };
}

/* ---------------- 8) Express router (admin endpoints) ---------------- */
// createRouter({ Product, Order, requireAdmin, config })
function createRouter(deps) {
    deps = deps || {};
    const { Product, Order, requireAdmin, config } = deps;
    if (typeof requireAdmin !== 'function') {
        throw new Error('smart-server: createRouter ko requireAdmin middleware do (sirf admin ko dikhna chahiye).');
    }
    const express = deps.express || require('express');
    const router = express.Router();
    router.use(express.json({ limit: '50kb' }));

    const safe = fn => (req, res) => Promise.resolve(fn(req, res)).catch(e => {
        console.error('algo error:', e);
        res.status(500).json({ error: 'Algorithm error' });
    });

    // Public: checkout par address se pincode/landmark nikalna
    router.post('/address/parse', (req, res) => {
        res.json(classifyAddress(req.body && req.body.address, config));
    });

    router.get('/listing-quality', requireAdmin, safe(async (req, res) => {
        const products = await Product.find({}).lean();
        const items = products.map(p => Object.assign({ id: p._id, name: p.name }, listingQuality(p))).sort((a, b) => a.score - b.score);
        const avg = items.length ? Math.round(items.reduce((s, x) => s + x.score, 0) / items.length) : 0;
        res.json({ count: items.length, average: avg, items: items.slice(0, Number(req.query.limit) || 100) });
    }));

    async function statsFor(p, orders) {
        const daily = buildDailySales(orders, p._id, 30);
        const f = forecastDemand(daily, { stock: p.stock, horizon: 14, leadTimeDays: Number((config || {}).leadTimeDays) || 5 });
        const orders7 = daily.slice(-7).reduce((a, b) => a + b, 0);
        return { daily, forecast: f, orders7 };
    }

    router.get('/forecast/:id', requireAdmin, safe(async (req, res) => {
        const p = await Product.findById(req.params.id).lean();
        if (!p) return res.status(404).json({ error: 'Product nahi mila' });
        const since = new Date(Date.now() - 31 * DAY);
        const orders = await Order.find({ createdAt: { $gte: since } }).lean();
        const s = await statsFor(p, orders);
        res.json({ product: { id: p._id, name: p.name, stock: p.stock }, daily: s.daily, ...s.forecast });
    }));

    router.get('/pricing-suggestions', requireAdmin, safe(async (req, res) => {
        const products = await Product.find({}).lean();
        const since = new Date(Date.now() - 31 * DAY);
        const orders = await Order.find({ createdAt: { $gte: since } }).lean();
        const out = [];
        for (const p of products) {
            const s = await statsFor(p, orders);
            const sug = suggestPrice(p, { avgDaily: s.forecast.avgDaily, daysOfCover: s.forecast.daysOfCover, orders7: s.orders7, views7: p.views7 != null ? p.views7 : null });
            if (sug.suggested !== sug.current) out.push(Object.assign({ id: p._id, name: p.name }, sug));
        }
        res.json({ count: out.length, items: out });
    }));

    router.post('/review/check', requireAdmin, (req, res) => {
        const b = req.body || {};
        res.json(moderateReview(b.review || {}, b.ctx || {}));
    });

    router.post('/order/risk', requireAdmin, (req, res) => {
        const b = req.body || {};
        res.json(scoreOrderRisk(b.order || {}, b.history || {}, config));
    });

    return router;
}

module.exports = {
    listingQuality, buildDailySales, forecastDemand, suggestPrice,
    moderateReview, rankReviews, sentiment, classifyAddress, scoreOrderRisk, createRouter
};
