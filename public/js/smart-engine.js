/* ==========================================================
   SMART ENGINE (browser) - Amazon/Flipkart jaise systems ke halke versions

   1) Behavior tracker      : user ne kya dekha/cart kiya/kharida (sirf is phone me, localStorage)
   2) Intent detection      : "diwali gift", "sasta sneakers" -> kaunsi category/irada (COSMO jaisa)
   3) Search ranking        : text match + intent + discount + stock + personalization (A9/A10 jaisa)
   4) Recommendations       : similarTo() item-to-item, recommendForYou(), homeRank()

   Privacy: data kisi server par nahi jata, sirf us user ke browser me rehta hai.
   ========================================================== */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.SmartEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /* ---------------- storage ---------------- */
    const KEY = 'se_events_v1';
    const MAX_EVENTS = 400;
    const memory = {};
    const store = {
        get(k) { try { return localStorage.getItem(k); } catch (e) { return memory[k] || null; } },
        set(k, v) { try { localStorage.setItem(k, v); } catch (e) { memory[k] = v; } }
    };
    function readEvents() { try { return JSON.parse(store.get(KEY)) || []; } catch (e) { return []; } }
    function writeEvents(list) { store.set(KEY, JSON.stringify(list.slice(-MAX_EVENTS))); }

    const WEIGHT = { view: 1, search: 0.5, cart: 3, buy: 5 };
    const HALF_LIFE_DAYS = 7;
    const DAY = 86400000;

    /* ---------------- 1) tracker ---------------- */
    // track('view'|'cart'|'buy', product)   ya   track('search', null, 'query')
    function track(type, product, query) {
        if (!WEIGHT[type]) return;
        const list = readEvents();
        list.push({ t: Date.now(), e: type, id: product ? String(product._id) : null, c: product ? (product.category || '') : '', q: query ? String(query).slice(0, 80) : '' });
        writeEvents(list);
    }

    function getProfile(now) {
        now = now || Date.now();
        const events = readEvents();
        const cats = {};
        let total = 0;
        events.forEach(ev => {
            if (!ev.c || ev.e === 'search') return;
            const ageDays = (now - ev.t) / DAY;
            const w = WEIGHT[ev.e] * Math.pow(0.5, ageDays / HALF_LIFE_DAYS);
            cats[ev.c] = (cats[ev.c] || 0) + w;
            total += w;
        });
        const maxCat = Math.max(0, ...Object.values(cats));
        const recentIds = events.filter(e => e.id && (e.e === 'view' || e.e === 'cart')).slice(-6).map(e => e.id).reverse();
        const boughtIds = events.filter(e => e.e === 'buy' && e.id).map(e => e.id);
        return { cats, maxCat, total, recentIds, boughtIds, events: events.length };
    }
    const hasProfile = p => p.total >= 3;   // kam se kam thoda behavior ho tabhi personalize karo

    /* ---------------- text helpers ---------------- */
    const STOP = new Set(['for', 'the', 'a', 'an', 'of', 'and', 'in', 'on', 'to', 'with', 'ke', 'ka', 'ki', 'me', 'mein', 'se', 'ko', 'aur', 'hai']);
    function stem(w) {
        if (w.length > 4 && w.endsWith('es')) return w.slice(0, -2);
        if (w.length > 3 && w.endsWith('s')) return w.slice(0, -1);
        return w;
    }
    function tokenize(s) {
        const raw = String(s || '').toLowerCase().match(/[a-z0-9\u0900-\u097f]+/g) || [];
        return raw.filter(w => !STOP.has(w)).map(stem);
    }
    function editDistance(a, b, max) {
        if (Math.abs(a.length - b.length) > max) return max + 1;
        const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
        for (let j = 1; j <= b.length; j++) dp[0][j] = j;
        for (let i = 1; i <= a.length; i++) {
            for (let j = 1; j <= b.length; j++) {
                dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
            }
        }
        return dp[a.length][b.length];
    }
    const discountOf = p => { const o = p.oldPrice || p.price; return Math.max(0, ((o - p.price) / o) || 0); };
    const inStock = p => p.stock == null || Number(p.stock) > 0;

    /* ---------------- 2) intent (COSMO-lite) ---------------- */
    // cats = tere shop ki category keys
    const INTENTS = [
        { name: 'festival', cats: ['festival', 'patake'], words: ['diwali', 'deepawali', 'festival', 'tyohar', 'tyauhar', 'dhanteras', 'puja', 'pooja', 'diya', 'rangoli', 'patake', 'patakha', 'cracker', 'lakshmi', 'ganesh', 'decoration', 'light', 'toran'] },
        { name: 'gift', cats: ['festival', 'electronics', 'clothes'], words: ['gift', 'present', 'tohfa', 'uphar', 'hamper', 'surprise', 'anniversary', 'birthday'] },
        { name: 'boys', cats: ['boy_fashion'], words: ['boy', 'ladka', 'ladke', 'beta'] },
        { name: 'kids', cats: ['children_fashion'], words: ['kid', 'child', 'children', 'baby', 'bacha', 'bachche', 'bachon', 'infant', 'toddler'] },
        { name: 'men', cats: ['man_fashion'], words: ['men', 'man', 'gent', 'shirt', 'jean', 'pant', 'trouser', 'kurta'] },
        { name: 'women', cats: ['clothes'], words: ['women', 'woman', 'lady', 'ladies', 'girl', 'saree', 'sari', 'kurti', 'dress', 'lehenga'] },
        { name: 'footwear', cats: ['boy_fashion', 'man_fashion', 'children_fashion'], words: ['shoe', 'sneaker', 'joote', 'jute', 'chappal', 'sandal', 'slipper'] },
        { name: 'winter', cats: ['clothes', 'man_fashion', 'children_fashion'], words: ['winter', 'sweater', 'jacket', 'hoodie', 'thand', 'sardi', 'blanket', 'razai', 'shawl'] },
        { name: 'electronics', cats: ['electronics'], words: ['mobile', 'phone', 'smartphone', 'tv', 'laptop', 'earphone', 'earbud', 'charger', 'headphone', 'speaker', 'watch', 'smartwatch', 'electronic', 'cable', 'powerbank'] },
        { name: 'grocery', cats: ['minutes'], words: ['atta', 'dal', 'rice', 'chawal', 'tea', 'chai', 'oil', 'tel', 'masala', 'sugar', 'cheeni', 'namak', 'grocery', 'kirana', 'ration', 'biscuit'] },
        { name: 'daily', cats: ['daily_uses'], words: ['soap', 'sabun', 'shampoo', 'toothpaste', 'brush', 'detergent', 'cleaning', 'towel', 'daily', 'bathroom', 'kitchen'] }
    ];
    const PRICE_WORDS = ['cheap', 'sasta', 'sasti', 'budget', 'offer', 'deal', 'discount', 'sale', 'kam'];

    function detectIntent(query) {
        const tokens = tokenize(query);
        const cats = {};
        const names = [];
        INTENTS.forEach(it => {
            const hit = tokens.some(t => it.words.includes(t) || it.words.some(w => t.length >= 4 && w.startsWith(t)));
            if (hit) { names.push(it.name); it.cats.forEach(c => { cats[c] = Math.max(cats[c] || 0, 1 / it.cats.length + 0.4); }); }
        });
        const priceSensitive = tokens.some(t => PRICE_WORDS.includes(t));
        return { tokens, names, cats, priceSensitive };
    }

    /* ---------------- 3) search ranking (A9/A10-lite) ---------------- */
    function textRelevance(p, qTokens, idf) {
        const nameTok = tokenize(p.name);
        const catTok = tokenize((p.category || '').replace(/_/g, ' ') + ' ' + (p.brand || ''));
        const descTok = new Set(tokenize(p.description));
        const nameLow = String(p.name || '').toLowerCase();
        let score = 0;
        qTokens.forEach(q => {
            const w = idf[q] || 1;
            let s = 0;
            if (nameTok.includes(q)) s = 3;
            else if (q.length >= 3 && nameTok.some(n => n.startsWith(q))) s = 2;
            else if (q.length >= 3 && nameLow.includes(q)) s = 1.2;
            else {
                const maxD = q.length >= 8 ? 2 : (q.length >= 5 ? 1 : 0);
                if (maxD && nameTok.some(n => editDistance(n, q, maxD) <= maxD)) s = 1.5;   // spelling galti
            }
            if (!s && catTok.includes(q)) s = 1.5;
            if (!s && descTok.has(q)) s = 0.5;
            score += s * w;
        });
        if (qTokens.length > 1 && nameLow.includes(qTokens.join(' '))) score += 2;
        return score / Math.max(1, qTokens.length);
    }

    function rankSearch(query, products, opts) {
        opts = opts || {};
        const intent = detectIntent(query);
        const qTokens = intent.tokens;
        const N = products.length || 1;
        const idf = {};
        qTokens.forEach(q => {
            const df = products.filter(p => tokenize(p.name).includes(q)).length;
            idf[q] = Math.log(1 + N / (1 + df)) / Math.log(1 + N);   // 0..1 ke aas-paas
            idf[q] = 0.6 + idf[q];                                    // 0.6..1.6
        });
        const profile = getProfile();
        const personalize = hasProfile(profile) && opts.personalize !== false;
        const out = [];
        products.forEach(p => {
            const rel = qTokens.length ? textRelevance(p, qTokens, idf) : 0;
            const intentBoost = (intent.cats[p.category] || 0) * 2.5;
            if (qTokens.length && rel <= 0 && intentBoost <= 0) return;   // bilkul match nahi
            let s = rel + intentBoost;
            s += discountOf(p) * 1.0;
            s += Math.log1p(Number(p.sold || p.orders || p.views || 0)) * 0.3;
            if (p.rating) s += (Number(p.rating) - 3) * 0.4;
            if (!inStock(p)) s -= 50;
            if (personalize && profile.maxCat > 0 && rel > 0) s += (profile.cats[p.category] || 0) / profile.maxCat * 1.5;
            if (intent.priceSensitive) s += discountOf(p) * 1.5 + (1 / (1 + p.price / 500));
            out.push(Object.assign({}, p, { _score: Number(s.toFixed(3)) }));
        });
        out.sort((a, b) => b._score - a._score);
        return out;
    }

    /* ---------------- 4) recommendations ---------------- */
    function jaccard(a, b) {
        const A = new Set(a), B = new Set(b);
        if (!A.size || !B.size) return 0;
        let inter = 0; A.forEach(x => { if (B.has(x)) inter++; });
        return inter / (A.size + B.size - inter);
    }

    // Ek hi session (30 min) me saath dekhe/cart kiye gaye items
    function coViewed(baseId) {
        const ev = readEvents().filter(e => e.id && e.e !== 'search');
        const counts = {};
        for (let i = 0; i < ev.length; i++) {
            if (ev[i].id !== baseId) continue;
            for (let j = 0; j < ev.length; j++) {
                if (ev[j].id === baseId || Math.abs(ev[j].t - ev[i].t) > 30 * 60000) continue;
                counts[ev[j].id] = (counts[ev[j].id] || 0) + 1;
            }
        }
        return counts;
    }

    function similarity(base, p) {
        let s = 0;
        if (base.category && base.category === p.category) s += 3;
        const ratio = Math.abs(Math.log((p.price || 1) / (base.price || 1)));
        s += 1.5 * (1 - Math.min(1, ratio / Math.log(3)));
        s += 3 * jaccard(tokenize(base.name), tokenize(p.name));
        return s;
    }

    function similarTo(base, products, n) {
        n = n || 10;
        const co = coViewed(String(base._id));
        const maxCo = Math.max(1, ...Object.values(co));
        const scored = products
            .filter(p => p._id !== base._id && p.imageUrl && p.mediaType !== 'video')
            .map(p => {
                let s = similarity(base, p) + (co[p._id] ? 2 * co[p._id] / maxCo : 0) + discountOf(p) * 0.5;
                if (!inStock(p)) s -= 50;
                return { p, s };
            })
            .sort((a, b) => b.s - a.s);
        // same naam wale duplicate hatao
        const seen = new Set(); const res = [];
        for (const x of scored) {
            const k = String(x.p.name).toLowerCase().trim();
            if (seen.has(k)) continue;
            seen.add(k); res.push(x.p);
            if (res.length >= n) break;
        }
        return res;
    }

    function recommendForYou(products, n, excludeIds) {
        n = n || 8;
        const profile = getProfile();
        const exclude = new Set((excludeIds || []).concat(profile.boughtIds).map(String));
        const base = products.filter(p => !exclude.has(String(p._id)) && p.imageUrl && p.mediaType !== 'video' && inStock(p));
        if (!hasProfile(profile)) return [];
        const recent = products.filter(p => profile.recentIds.slice(0, 3).includes(String(p._id)));
        const scored = base.map(p => {
            let s = (profile.cats[p.category] || 0) / (profile.maxCat || 1) * 3;
            if (recent.length) s += Math.max(...recent.map(r => similarity(r, p))) * 0.5;
            s += discountOf(p) * 0.7;
            return { p, s };
        }).sort((a, b) => b.s - a.s);
        return diversify(scored.map(x => x.p), n, 3);
    }

    // Top list me ek hi category ke 'maxPer' se zyada na aaye
    function diversify(list, n, maxPer) {
        const cnt = {}; const res = []; const rest = [];
        list.forEach(p => {
            const c = p.category || '';
            if ((cnt[c] || 0) < maxPer) { cnt[c] = (cnt[c] || 0) + 1; res.push(p); } else rest.push(p);
        });
        return res.concat(rest).slice(0, n);
    }

    // Home page ka order: purana order + user ki pasand, lekin top 10 me ek category 4 se zyada nahi
    function homeRank(products) {
        const profile = getProfile();
        if (!hasProfile(profile)) return products;
        const N = products.length || 1;
        const scored = products.map((p, i) => ({
            p, s: (1 - i / N) + (profile.cats[p.category] || 0) / (profile.maxCat || 1) * 1.5
        })).sort((a, b) => b.s - a.s).map(x => x.p);
        const head = diversify(scored.slice(0, 10), 10, 4);
        const headIds = new Set(head.map(p => p._id));
        return head.concat(scored.filter(p => !headIds.has(p._id)));
    }

    return { track, getProfile, detectIntent, rankSearch, similarTo, recommendForYou, homeRank, tokenize };
});
