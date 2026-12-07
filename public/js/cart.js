/* ==========================================================
   CART PAGE (Amazon style)
   - Khali cart: house + bird image
   - Bhara cart: Total + Proceed to Buy, FREE delivery card, Select/Deselect all,
     item cards (checkbox, price, qty pill, Delete, Save, Share), price breakdown,
     "saved" strip, PS Prime banner, "Saved for later".
   Cart data wahi hai jo baaki site use karti hai: localStorage 'diwali_cart'
   ========================================================== */
(function () {
    'use strict';

    /* ---------- Yahan apni shop ke hisaab se badlo ---------- */
    const DEFAULTS = {
        deliveryFee: 40,            // delivery ki listed fee (0 = row chhup jayegi)
        freeDeliveryAbove: 0,       // 0 = hamesha FREE; 199 = ₹199 se upar FREE, kam par fee lagegi
        marketplaceFee: 0,          // 5 karoge to "Marketplace Fee" row dikhegi
        deliveryDays: 3,
        maxQty: 10,
        primePage: '',              // 'prime.html' jab PS Prime ka page ban jaye
        primeBanner: {
            enabled: true,
            text: 'Enjoy the best shopping experience with FREE, fast deliveries, PS Prime offers & much more',
            head: 'Unlock PS Prime',
            cta: 'Join PS Prime'
        }
    };
    const CFG = Object.assign({}, DEFAULTS, window.SHOP_CONFIG || {}, window.CART_CONFIG || {});
    CFG.primeBanner = Object.assign({}, DEFAULTS.primeBanner, (window.CART_CONFIG || {}).primeBanner || {});

    const CART_KEY = 'diwali_cart';
    const SAVED_KEY = 'diwali_saved';
    const DESEL_KEY = 'diwali_cart_desel';     // jo items select NAHI hain
    const HOLD_KEY = 'diwali_cart_hold';       // purana tareeka; ab sirf bachi hui cheezein wapas laane ke liye
    const CHECKOUT_KEY = 'diwali_checkout';    // checkout.html yahin se items padhta hai

    /* ---------- helpers ---------- */
    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
    const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full */ } };
    const money = n => '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const bigPrice = n => {
        const [i, d] = Number(n || 0).toFixed(2).split('.');
        return `₹${Number(i).toLocaleString('en-IN')}<sup>${d}</sup>`;
    };
    const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const deliveryDate = () => { const d = new Date(Date.now() + CFG.deliveryDays * 86400000); return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`; };

    const ICON = {
        trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/></svg>',
        plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
        minus: '<svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg>',
        share: '<svg viewBox="0 0 24 24"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 10.5l6.8-4M8.6 13.5l6.8 4"/></svg>',
        check: '<svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg>'
    };

    /* ---------- state ---------- */
    let cart = [];
    let saved = [];
    let desel = new Set();
    let lastRemoved = null;
    const priceNotes = {};      // id -> purana price (sirf is visit ke liye)

    const isAvailable = it => !it.unavailable && (it.stock == null || Number(it.stock) > 0);
    const isSelected = it => isAvailable(it) && !desel.has(it._id);
    const maxQtyFor = it => Math.max(1, Math.min(CFG.maxQty, it.stock == null ? CFG.maxQty : Number(it.stock)));

    function persist() {
        write(CART_KEY, cart.map(stripFlags));
        write(SAVED_KEY, saved.map(stripFlags));
        write(DESEL_KEY, Array.from(desel));
    }
    function stripFlags(it) { const c = Object.assign({}, it); delete c.unavailable; return c; }

    /* ---------- totals ---------- */
    function totals() {
        const sel = cart.filter(isSelected);
        const items = sel.reduce((s, i) => s + i.price * i.qty, 0);
        const qty = sel.reduce((s, i) => s + i.qty, 0);
        const mrp = sel.reduce((s, i) => s + (i.oldPrice || i.price) * i.qty, 0);
        const fee = items > 0 ? Number(CFG.deliveryFee) || 0 : 0;
        const free = !CFG.freeDeliveryAbove || items >= CFG.freeDeliveryAbove;
        const charged = free ? 0 : fee;
        const market = items > 0 ? Number(CFG.marketplaceFee) || 0 : 0;
        return {
            sel, items, qty, fee, free, charged, market,
            listed: items + fee + market,
            order: items + charged + market,
            saved: Math.max(0, mrp - items) + (free ? fee : 0)
        };
    }

    /* ---------- render pieces ---------- */
    function itemHtml(it) {
        const old = it.oldPrice || it.price;
        const off = Math.max(0, Math.round(((old - it.price) / old) * 100) || 0);
        const ok = isAvailable(it);
        const stock = !ok ? '<div class="c-stock out">Currently unavailable</div>'
            : (it.stock != null && Number(it.stock) <= 5 ? `<div class="c-stock low">Only ${Number(it.stock)} left in stock</div>` : '<div class="c-stock">In stock</div>');
        const deliv = (!CFG.freeDeliveryAbove)
            ? `FREE delivery <b>${deliveryDate()}</b>`
            : `Delivery by <b>${deliveryDate()}</b>`;
        return `
        <div class="c-item${ok ? '' : ' c-gone'}" data-id="${esc(it._id)}">
            <div class="c-item-main">
                <label class="c-check"><input type="checkbox" data-act="select" ${isSelected(it) ? 'checked' : ''} ${ok ? '' : 'disabled'} aria-label="Select item"><span class="c-box"></span></label>
                <a class="c-img" href="/product.html?id=${esc(it._id)}"><img src="${esc(it.imageUrl)}" alt="" onerror="this.style.visibility='hidden'"></a>
                <div class="c-info">
                    <a class="c-title" href="/product.html?id=${esc(it._id)}">${esc(it.name)}</a>
                    ${it.soldLastMonth ? `<div class="c-bought">${esc(it.soldLastMonth)}+ bought in past month</div>` : ''}
                    <div class="c-price-row">${off > 0 ? `<span class="c-off">-${off}%</span>` : ''}<span class="c-price">${bigPrice(it.price)}</span></div>
                    ${off > 0 ? `<div class="c-mrp">M.R.P.: <s>${money(old)}</s></div>` : ''}
                    ${priceNotes[it._id] != null ? `<div class="c-note">Price badal gaya: ${money(priceNotes[it._id])} se ${money(it.price)}</div>` : ''}
                    ${ok ? `<div class="c-deliv">${deliv}</div>` : ''}
                    ${stock}
                </div>
            </div>
            <div class="c-actions">
                ${ok ? `
                <div class="c-qty">
                    <button type="button" data-act="${it.qty <= 1 ? 'delete' : 'dec'}" aria-label="${it.qty <= 1 ? 'Remove' : 'Kam karo'}">${it.qty <= 1 ? ICON.trash : ICON.minus}</button>
                    <span class="c-qty-n">${it.qty}</span>
                    <button type="button" data-act="inc" aria-label="Badhao" ${it.qty >= maxQtyFor(it) ? 'disabled style="opacity:.35"' : ''}>${ICON.plus}</button>
                </div>` : ''}
                <button class="c-btn" type="button" data-act="delete">Delete</button>
                <button class="c-btn" type="button" data-act="save">Save</button>
                <button class="c-btn c-btn-ic" type="button" data-act="share" aria-label="Share">${ICON.share}</button>
            </div>
        </div>`;
    }

    function perksHtml(t) {
        if (t.items <= 0) return '';
        const card = (inner) => `<div class="c-perk">${inner}</div>`;
        if (CFG.freeDeliveryAbove && !t.free) {
            const need = CFG.freeDeliveryAbove - t.items;
            const pct = Math.min(100, Math.round((t.items / CFG.freeDeliveryAbove) * 100));
            return card(`<div class="c-perk-text">Add <b>${money(need)}</b> more for FREE delivery<div class="c-bar"><span style="width:${pct}%"></span></div></div>`);
        }
        return card(`<span class="c-perk-ic">${ICON.check}</span><div class="c-perk-text"><b>FREE delivery</b> on this order<div class="c-perk-sub">Delivery by ${deliveryDate()}</div></div>`);
    }

    function breakdownHtml(t) {
        if (t.items <= 0) return '';
        let h = `<div class="c-row"><span>Items:</span><span>${money(t.items)}</span></div>`;
        if (t.fee > 0) h += `<div class="c-row"><span>Delivery:</span><span>${money(t.fee)}</span></div>`;
        if (t.market > 0) h += `<div class="c-row"><span>Marketplace Fee:</span><span>${money(t.market)}</span></div>`;
        if (t.fee > 0 || t.market > 0) h += `<div class="c-row"><span>Total:</span><span>${money(t.listed)}</span></div>`;
        if (t.fee > 0 && t.free) h += `<div class="c-row green"><span>Free Delivery</span><span>-${money(t.fee)}</span></div>`;
        h += `<div class="c-row order"><span>Order Total:</span><span>${money(t.order)}</span></div>`;
        return h;
    }

    function primeHtml() {
        const b = CFG.primeBanner;
        if (!b.enabled) return '';
        return `
        <div class="c-prime">
            <div class="c-prime-tag"><span class="t1">Special Offer</span><span class="t2">For you!</span></div>
            <div class="c-prime-text">${esc(b.text)}</div>
            <div class="c-prime-head">${esc(b.head)}</div>
            <button class="c-prime-btn" id="cPrimeBtn" type="button">${esc(b.cta)}</button>
        </div>`;
    }

    function laterHtml(it, i) {
        return `
        <div class="c-later-item" data-saved="${i}">
            <a href="/product.html?id=${esc(it._id)}"><img src="${esc(it.imageUrl)}" alt="" onerror="this.style.visibility='hidden'"></a>
            <div>
                <div class="c-later-name">${esc(it.name)}</div>
                <div class="c-later-price">${money(it.price)}</div>
                <div class="c-later-actions">
                    <button class="c-btn" type="button" data-sact="move">Move to cart</button>
                    <button class="c-btn" type="button" data-sact="delete">Delete</button>
                </div>
            </div>
        </div>`;
    }

    /* ---------- main render ---------- */
    function render() {
        const empty = cart.length === 0;
        $('cEmpty').hidden = !empty;
        $('cFull').hidden = empty;

        if (!empty) {
            const t = totals();
            $('cTopTotal').innerHTML = bigPrice(t.order);
            const btn = $('cProceed');
            btn.textContent = t.qty ? `Proceed to Buy (${t.qty} item${t.qty > 1 ? 's' : ''})` : 'Select items to buy';
            btn.disabled = !t.qty;
            $('cPerks').innerHTML = perksHtml(t);
            const allSel = cart.filter(isAvailable).every(i => !desel.has(i._id));
            $('cSelectAll').textContent = allSel ? 'Deselect all items' : 'Select all items';
            $('cItems').innerHTML = cart.map(itemHtml).join('');
            $('cBreakdown').innerHTML = breakdownHtml(t);
            const strip = $('cSavedStrip');
            if (t.saved > 0) { strip.hidden = false; strip.innerHTML = `<span>${money(t.saved).replace('.00', '')} saved</span>`; }
            else strip.hidden = true;
            $('cPrime').innerHTML = primeHtml();
            const pb = $('cPrimeBtn');
            if (pb) pb.onclick = () => { if (CFG.primePage) window.location.href = CFG.primePage; else toast('PS Prime jald aa raha hai!'); };
        }

        $('cLater').hidden = saved.length === 0;
        $('cLaterItems').innerHTML = saved.map(laterHtml).join('');
        updateBadge();
    }

    function updateBadge() {
        const n = cart.reduce((s, i) => s + (Number(i.qty) || 1), 0);
        const b = $('cNavBadge');
        if (!b) return;
        b.hidden = n <= 0;
        b.textContent = n > 99 ? '99+' : String(n);
    }

    /* ---------- toast ---------- */
    let toastTimer;
    function toast(msg, undoFn) {
        const t = $('cToast');
        t.innerHTML = `<span>${esc(msg)}</span>${undoFn ? '<button type="button" id="cUndo">Undo</button>' : ''}`;
        t.classList.add('show');
        if (undoFn) $('cUndo').onclick = () => { undoFn(); t.classList.remove('show'); };
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => t.classList.remove('show'), 4000);
    }

    /* ---------- actions ---------- */
    function findIdx(id) { return cart.findIndex(i => i._id === id); }

    function removeItem(id) {
        const idx = findIdx(id);
        if (idx < 0) return;
        const [it] = cart.splice(idx, 1);
        lastRemoved = { it, idx };
        persist(); render();
        toast('Item cart se hata diya', () => {
            if (!lastRemoved) return;
            cart.splice(Math.min(lastRemoved.idx, cart.length), 0, lastRemoved.it);
            lastRemoved = null; persist(); render();
        });
    }

    function saveForLater(id) {
        const idx = findIdx(id);
        if (idx < 0) return;
        const [it] = cart.splice(idx, 1);
        desel.delete(id);
        if (!saved.find(s => s._id === id)) saved.push(it);
        persist(); render();
        toast('Save for later me daal diya');
    }

    function share(id) {
        const it = cart.find(i => i._id === id);
        const url = window.location.origin + '/product.html?id=' + id;
        if (navigator.share) navigator.share({ title: it ? it.name : 'Product', url }).catch(() => {});
        else if (navigator.clipboard) { navigator.clipboard.writeText(url); toast('Link copy ho gaya'); }
    }

    function proceed() {
        const t = totals();
        if (!t.qty) { toast('Pehle koi item select karo'); return; }
        // Cart aur Buy Now dono ka ek hi page: checkout.html. Cart me kuch badla nahi jata;
        // order hone par checkout.html khud kharide hue items cart se hata deta hai.
        write(CHECKOUT_KEY, { source: 'cart', ts: Date.now(), items: t.sel.map(stripFlags) });
        window.location.href = 'checkout.html';
    }

    function restoreHeld() {
        const held = read(HOLD_KEY, []);
        if (!held.length) { localStorage.removeItem(HOLD_KEY); return; }
        const cur = read(CART_KEY, []);
        held.forEach(h => {
            const ex = cur.find(c => c._id === h._id);
            if (!ex) { cur.push(h); }
        });
        write(CART_KEY, cur);
        localStorage.removeItem(HOLD_KEY);
    }

    /* ---------- events ---------- */
    function bind() {
        $('cItems').addEventListener('click', e => {
            const el = e.target.closest('[data-act]');
            if (!el) return;
            const card = el.closest('.c-item');
            const id = card && card.dataset.id;
            const it = cart.find(i => i._id === id);
            const act = el.dataset.act;
            if (!it) return;
            if (act === 'inc') { if (it.qty < maxQtyFor(it)) { it.qty++; persist(); render(); } }
            else if (act === 'dec') { if (it.qty > 1) { it.qty--; persist(); render(); } }
            else if (act === 'delete') removeItem(id);
            else if (act === 'save') saveForLater(id);
            else if (act === 'share') share(id);
        });
        $('cItems').addEventListener('change', e => {
            const el = e.target.closest('[data-act="select"]');
            if (!el) return;
            const id = el.closest('.c-item').dataset.id;
            if (el.checked) desel.delete(id); else desel.add(id);
            persist(); render();
        });
        $('cSelectAll').onclick = () => {
            const allSel = cart.filter(isAvailable).every(i => !desel.has(i._id));
            if (allSel) cart.forEach(i => desel.add(i._id)); else desel.clear();
            persist(); render();
        };
        $('cProceed').onclick = proceed;
        $('cViewDetails').onclick = e => { e.preventDefault(); const b = $('cBreakdown'); if (b) b.scrollIntoView({ behavior: 'smooth', block: 'center' }); };

        $('cLaterItems').addEventListener('click', e => {
            const el = e.target.closest('[data-sact]');
            if (!el) return;
            const i = Number(el.closest('.c-later-item').dataset.saved);
            const it = saved[i];
            if (!it) return;
            if (el.dataset.sact === 'move') {
                saved.splice(i, 1);
                const ex = cart.find(c => c._id === it._id);
                if (ex) ex.qty = Math.min(maxQtyFor(ex), ex.qty + (it.qty || 1)); else cart.push(Object.assign({}, it, { qty: it.qty || 1 }));
                persist(); render(); toast('Cart me wapas daal diya');
            } else {
                saved.splice(i, 1); persist(); render();
            }
        });
    }

    /* ---------- header (back + search) ---------- */
    function initHeader() {
        let ok = false;
        if (typeof window.renderSearchBar === 'function') {
            try { window.renderSearchBar('search-bar-container'); ok = !!$('search-bar-container').children.length; } catch (e) { ok = false; }
        }
        if (!ok) {
            $('search-bar-container').innerHTML = '<div class="c-fallback-search" onclick="window.location.href=\'index.html\'">Search for Products...</div>';
        }
    }

    /* ---------- server se latest price / stock ---------- */
    async function refreshFromServer() {
        if (!cart.length) return;
        try {
            const res = await fetch('/api/products?limit=200');
            const all = await res.json();
            if (!Array.isArray(all) || !all.length) return;     // khali/galat jawab par cart ko mat chhedo
            const complete = all.length < 200;                  // list poori nahi aayi ho to 'gaya hua' mat maano
            const map = new Map(all.map(p => [p._id, p]));
            let changed = false;
            cart.forEach(it => {
                const p = map.get(it._id);
                if (!p) { if (complete && !it.unavailable) { it.unavailable = true; changed = true; } return; }
                if (it.unavailable) { delete it.unavailable; changed = true; }
                if (Number(it.price) !== Number(p.price)) { priceNotes[it._id] = it.price; changed = true; }
                ['price', 'oldPrice', 'stock', 'imageUrl', 'name', 'category', 'soldLastMonth'].forEach(k => {
                    if (p[k] !== undefined && it[k] !== p[k]) { it[k] = p[k]; changed = true; }
                });
                if (it.stock != null && Number(it.stock) > 0 && it.qty > Number(it.stock)) { it.qty = Number(it.stock); changed = true; }
            });
            if (changed) { persist(); render(); }
        } catch (e) { /* offline: purana data chalega */ }
    }

    /* ---------- boot ---------- */
    function boot() {
        initHeader();
        restoreHeld();
        cart = read(CART_KEY, []).filter(i => i && i._id && Number(i.price) >= 0).map(i => Object.assign({}, i, { qty: Math.max(1, Number(i.qty) || 1) }));
        saved = read(SAVED_KEY, []);
        desel = new Set(read(DESEL_KEY, []));
        bind();
        render();
        refreshFromServer();
        window.addEventListener('pageshow', e => {       // back dabane par fresh data
            if (e.persisted) { restoreHeld(); cart = read(CART_KEY, []).map(i => Object.assign({}, i, { qty: Math.max(1, Number(i.qty) || 1) })); render(); }
        });
    }
    boot();
})();
