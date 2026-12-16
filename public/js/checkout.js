/* ==========================================================
   CHECKOUT (ek hi page): Buy Now aur Cart ka Proceed to Buy dono yahin aate hain
   Steps: 1 Address  ->  2 Payment  ->  3 Confirm order  ->  Order placed

   Items kahan se aate hain (localStorage 'diwali_checkout'):
     { source: 'buy',  items: [ek product]  }   product page ka Buy Now (cart ko nahi chhedta)
     { source: 'cart', items: [selected...]  }  cart page ka Proceed to Buy
   Order hone par 'cart' wale kharide hue items cart se hat jate hain.

   Payment:
     UPI  -> customer apne UPI app se pay karta hai, phir UTR + screenshot daalta hai (admin verify karta hai)
     COD  -> delivery par pay
   ========================================================== */
(function () {
    'use strict';

    const DEFAULTS = {
        deliveryFee: 40, freeDeliveryAbove: 0, marketplaceFee: 0, deliveryDays: 3, maxQty: 10,
        upiId: '', payeeName: 'Indian Celebration', codEnabled: true
    };
    const CFG = Object.assign({}, DEFAULTS, window.SHOP_CONFIG || {});

    const CART_KEY = 'diwali_cart';
    const CHECKOUT_KEY = 'diwali_checkout';
    const DESEL_KEY = 'diwali_cart_desel';
    const ADDR_PREFIX = 'diwali_addresses_';
    const SEL_PREFIX = 'diwali_addr_sel_';
    const FRESH_MS = 2 * 60 * 60 * 1000;      // checkout data 2 ghante tak maanya

    /* ---------------- helpers ---------------- */
    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
    const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full */ } };
    const money = n => '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const deliveryDate = () => { const d = new Date(Date.now() + CFG.deliveryDays * 86400000); return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`; };

    const SVG = inner => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
    const CHECK = SVG('<path d="M5 12l5 5 9-10"/>');
    const PIN = SVG('<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>');

    /* ---------------- pure logic (tests me bhi use hota hai) ---------------- */
    const isAvailable = it => !it.unavailable && (it.stock == null || Number(it.stock) > 0);

    function totalsFor(items) {
        const sel = items.filter(isAvailable);
        const sum = sel.reduce((s, i) => s + i.price * i.qty, 0);
        const qty = sel.reduce((s, i) => s + i.qty, 0);
        const mrp = sel.reduce((s, i) => s + (i.oldPrice || i.price) * i.qty, 0);
        const fee = sum > 0 ? Number(CFG.deliveryFee) || 0 : 0;
        const free = !CFG.freeDeliveryAbove || sum >= CFG.freeDeliveryAbove;
        const charged = free ? 0 : fee;
        const market = sum > 0 ? Number(CFG.marketplaceFee) || 0 : 0;
        return { sel, items: sum, qty, fee, free, charged, market, listed: sum + fee + market, order: sum + charged + market, saved: Math.max(0, mrp - sum) + (free ? fee : 0) };
    }

    function validateAddress(a) {
        const e = {};
        if (!a || String(a.name || '').trim().length < 2) e.name = 'Poora naam likho';
        if (!/^[6-9]\d{9}$/.test(String(a.phone || '').trim())) e.phone = '10 ank ka sahi mobile number likho';
        if (!/^[1-9]\d{5}$/.test(String(a.pincode || '').trim())) e.pincode = '6 ank ka sahi pincode likho';
        if (String(a.city || '').trim().length < 2) e.city = 'City / gaon ka naam likho';
        if (String(a.house || '').trim().length < 5) e.house = 'House no., gali / mohalla likho (kam se kam 5 akshar)';
        return e;
    }

    function composeAddress(a) {
        const parts = [a.name, a.phone, a.house];
        if (a.landmark && String(a.landmark).trim()) parts.push('Near ' + String(a.landmark).trim());
        parts.push(a.city);
        if (a.state && String(a.state).trim()) parts.push(a.state);
        parts.push(a.pincode);
        return parts.map(x => String(x == null ? '' : x).trim()).filter(Boolean).join(', ');
    }

    const validUtr = u => /^\d{12}$/.test(String(u || '').trim());

    const UPI_SCHEMES = { any: 'upi://pay', phonepe: 'phonepe://pay', gpay: 'tez://upi/pay', paytm: 'paytmmp://pay' };
    function upiLink(app, o) {
        const base = UPI_SCHEMES[app] || UPI_SCHEMES.any;
        const q = [['pa', o.pa], ['pn', o.pn], ['am', Number(o.am).toFixed(2)], ['cu', 'INR'], ['tn', o.tn]]
            .map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
        return base + '?' + q;
    }

    // Server ko jo order bhejna hai (server.js ke /api/order ke fields)
    function buildOrderPayload(o) {
        const t = totalsFor(o.items);
        return {
            user: o.userId,
            cart: JSON.stringify(t.sel.map(i => ({ _id: i._id, name: i.name, price: i.price, oldPrice: i.oldPrice, imageUrl: i.imageUrl, category: i.category, qty: i.qty }))),
            total: t.order,
            address: composeAddress(o.address),
            utr: o.pay === 'upi' ? String(o.utr || '').trim() : '',
            paymentProof: o.pay === 'upi' ? (o.proof || '') : '',
            paymentMethod: o.pay
        };
    }

    /* ---------------- state ---------------- */
    const state = {
        step: 1, source: 'cart', items: [], user: null, userId: '', addresses: [], selAddr: null,
        editing: null, errors: {}, pay: '', utr: '', proof: '', placing: false, notes: [], done: null, ready: false
    };
    const norm = i => Object.assign({}, i, { qty: Math.max(1, Number(i.qty) || 1), price: Number(i.price) || 0 });

    function loadItems() {
        const co = read(CHECKOUT_KEY, null);
        const fresh = co && Array.isArray(co.items) && co.items.length && (Date.now() - (co.ts || 0)) < FRESH_MS;
        if (fresh) {
            state.source = co.source === 'buy' ? 'buy' : 'cart';
            state.items = co.items.map(norm);
        } else {
            const desel = new Set(read(DESEL_KEY, []));
            state.source = 'cart';
            state.items = read(CART_KEY, []).filter(i => i && i._id && !desel.has(i._id)).map(norm);
        }
    }

    function loadUser() {
        let u = null;
        try { u = JSON.parse(localStorage.getItem('currentUser')); } catch (e) { u = null; }
        state.user = u;
        state.userId = u ? String(u.email || u.phone || u.mobile || '') : '';
        if (state.userId) {
            state.addresses = read(ADDR_PREFIX + state.userId, []);
            const sel = localStorage.getItem(SEL_PREFIX + state.userId);
            state.selAddr = state.addresses.some(a => a.id === sel) ? sel : (state.addresses[0] ? state.addresses[0].id : null);
        }
    }
    const selectedAddress = () => state.addresses.find(a => a.id === state.selAddr) || null;
    function saveAddresses() {
        write(ADDR_PREFIX + state.userId, state.addresses);
        if (state.selAddr) { try { localStorage.setItem(SEL_PREFIX + state.userId, state.selAddr); } catch (e) { /* ignore */ } }
    }

    /* ---------------- toast ---------------- */
    let toastT;
    function toast(msg) {
        const t = $('kToast');
        t.textContent = msg;
        t.classList.add('show');
        clearTimeout(toastT);
        toastT = setTimeout(() => t.classList.remove('show'), 3600);
    }

    /* ---------------- views ---------------- */
    function addrLine(a) {
        return `${esc(a.house)}${a.landmark ? ', Near ' + esc(a.landmark) : ''}, ${esc(a.city)}${a.state ? ', ' + esc(a.state) : ''} - ${esc(a.pincode)}`;
    }

    function deliveringBlock() {
        const a = selectedAddress();
        if (!a) return '';
        return `
        <div class="k-deliver">
            <span class="k-deliver-ic">${PIN}</span>
            <div class="k-deliver-txt"><b>Delivering to ${esc(a.name)}, ${esc(String(a.city).toUpperCase())}</b><div>${addrLine(a)}</div></div>
            <button class="k-link" type="button" data-act="goto" data-n="1">Change</button>
        </div>`;
    }

    function viewBlocked() {
        return `
        <section class="k-center">
            <h2 class="k-h">Order ke liye login karo</h2>
            <p class="k-muted">Login ke baad aapka address aur orders safe rehte hain.</p>
            <a class="k-btn k-yellow" href="index.html?login=true" id="kLogin">Login / Register</a>
        </section>`;
    }

    function viewEmpty() {
        return `
        <section class="k-center">
            <h2 class="k-h">Checkout ke liye koi item nahi hai</h2>
            <a class="k-btn k-yellow" href="index.html">Continue Shopping</a>
        </section>`;
    }

    function viewAddress() {
        if (state.editing) return viewAddressForm();
        const list = state.addresses;
        if (!list.length) { state.editing = prefillAddress(); return viewAddressForm(); }
        return `
        <section class="k-sec">
            <h2 class="k-h">Select a delivery address</h2>
            ${list.map(a => `
            <div class="k-card k-addr${a.id === state.selAddr ? ' sel' : ''}" data-act="addr-select" data-id="${esc(a.id)}">
                <div class="k-addr-main">
                    <b>${esc(a.name)}</b> <span class="k-muted">· ${esc(a.phone)}</span>
                    <div class="k-addr-line">${addrLine(a)}</div>
                    <button class="k-link" type="button" data-act="addr-edit" data-id="${esc(a.id)}">Edit</button>
                </div>
                <span class="k-radio${a.id === state.selAddr ? ' on' : ''}"></span>
            </div>`).join('')}
            <button class="k-add" type="button" data-act="addr-add">+ Add a new address</button>
            <button class="k-btn k-yellow" type="button" data-act="addr-deliver" ${state.selAddr ? '' : 'disabled'}>Deliver to this address</button>
        </section>`;
    }

    function prefillAddress() {
        const u = state.user || {};
        const a = { id: '', name: u.name || u.fullName || '', phone: String(u.phone || u.mobile || '').replace(/\D/g, '').slice(-10), pincode: '', city: '', state: '', house: '', landmark: '' };
        const loc = localStorage.getItem('user_location');         // "City - 812006"
        if (loc) { const p = String(loc).split(' - '); a.city = (p[0] || '').trim(); a.pincode = (p[1] || '').replace(/\D/g, '').slice(0, 6); }
        return a;
    }

    function viewAddressForm() {
        const a = state.editing, er = state.errors || {};
        const f = (key, label, attrs, extra) => `
            <label class="k-field${er[key] ? ' bad' : ''}">
                <span>${label}</span>
                <input data-f="${key}" value="${esc(a[key])}" ${attrs || ''} autocomplete="off">
                ${er[key] ? `<em>${esc(er[key])}</em>` : ''}${extra || ''}
            </label>`;
        return `
        <section class="k-sec">
            <h2 class="k-h">${a.id ? 'Edit address' : 'Add a new address'}</h2>
            ${f('name', 'Full name', 'type="text"')}
            ${f('phone', 'Mobile number', 'type="tel" inputmode="numeric" maxlength="10"')}
            ${f('pincode', 'Pincode', 'type="tel" inputmode="numeric" maxlength="6"', '<small id="kHint" class="k-hint"></small>')}
            ${f('city', 'Town / City', 'type="text"')}
            ${f('state', 'State (optional)', 'type="text"')}
            ${f('house', 'House no., Building, Gali / Mohalla', 'type="text"')}
            ${f('landmark', 'Landmark (optional), jaise "pani tanki ke paas"', 'type="text"')}
            <button class="k-btn k-yellow" type="button" data-act="addr-save">Save and continue</button>
            ${state.addresses.length ? '<button class="k-btn k-ghost" type="button" data-act="addr-cancel">Cancel</button>' : ''}
        </section>`;
    }

    function payOption(id, title, sub, disabled, extra) {
        const on = state.pay === id;
        return `
        <div class="k-card k-pay${on ? ' sel' : ''}${disabled ? ' off' : ''}" ${disabled ? '' : `data-act="pay-select" data-v="${id}"`}>
            <div class="k-pay-main"><div class="k-pay-title">${title}</div>${sub ? `<div class="k-pay-sub">${sub}</div>` : ''}${extra || ''}</div>
            <span class="k-radio${on ? ' on' : ''}${disabled ? ' dis' : ''}"></span>
        </div>`;
    }

    function viewPayment() {
        const t = totalsFor(state.items);
        const upiOk = !!String(CFG.upiId || '').trim();
        const rec = [];
        if (onlineEnabled()) rec.push(payOption('online', 'Pay online (UPI, Cards, Net Banking)', 'Razorpay se secure payment'));
        rec.push(payOption('upi', 'Pay by any UPI App', upiOk ? 'Google Pay, PhonePe, Paytm and more' : 'UPI abhi set nahi hai', !upiOk));
        const more = [];
        if (CFG.codEnabled) more.push(payOption('cod', 'Cash on Delivery / Pay on Delivery', 'Order ke saath aane par pay karo'));
        more.push(payOption('netbanking', 'Net Banking', 'Jald aa raha hai', true));
        more.push(payOption('emi', 'EMI', 'Jald aa raha hai', true));
        return `
        <section class="k-sec">
            <div class="k-paybar"><span>Order total</span><b>${money(t.order)}</b></div>
            ${deliveringBlock()}
            <div class="k-label">RECOMMENDED</div>
            ${rec.join('')}
            <div class="k-label">CREDIT &amp; DEBIT CARDS</div>
            ${payOption('card', 'Credit / Debit card', 'Jald aa raha hai', true)}
            <div class="k-label">MORE WAYS TO PAY</div>
            ${more.join('')}
            <button class="k-btn k-yellow" type="button" data-act="pay-continue" ${state.pay ? '' : 'disabled'}>Continue</button>
        </section>`;
    }

    function breakdownHtml(t) {
        let h = `<div class="k-row"><span>Items:</span><span>${money(t.items)}</span></div>`;
        if (t.fee > 0) h += `<div class="k-row"><span>Delivery:</span><span>${money(t.fee)}</span></div>`;
        if (t.market > 0) h += `<div class="k-row"><span>Marketplace Fee:</span><span>${money(t.market)}</span></div>`;
        if (t.fee > 0 || t.market > 0) h += `<div class="k-row"><span>Total:</span><span>${money(t.listed)}</span></div>`;
        if (t.fee > 0 && t.free) h += `<div class="k-row green"><span>Free Delivery</span><span>-${money(t.fee)}</span></div>`;
        h += `<div class="k-row order"><span>Order Total:</span><span>${money(t.order)}</span></div>`;
        return h;
    }

    function upiPanel(t) {
        const o = { pa: CFG.upiId, pn: CFG.payeeName, am: t.order, tn: 'Indian Celebration order' };
        return `
        <div class="k-card k-upi">
            <div class="k-upi-step"><span>1</span> ${money(t.order)} pay karo</div>
            <div class="k-upi-id">UPI ID: <b>${esc(CFG.upiId)}</b> <button class="k-link" type="button" data-act="upi-copy">Copy</button></div>
            <div class="k-upi-apps">
                <a class="k-app" href="${esc(upiLink('phonepe', o))}">PhonePe</a>
                <a class="k-app" href="${esc(upiLink('gpay', o))}">Google Pay</a>
                <a class="k-app" href="${esc(upiLink('paytm', o))}">Paytm</a>
                <a class="k-app" href="${esc(upiLink('any', o))}">Other UPI app</a>
            </div>
            <div class="k-upi-step"><span>2</span> Pay karne ke baad ye bharo</div>
            <label class="k-field"><span>UTR / Transaction ID (12 ank)</span>
                <input id="kUtr" inputmode="numeric" maxlength="12" value="${esc(state.utr)}" placeholder="123456789012" autocomplete="off"></label>
            <label class="k-proof"><span id="kProofLbl">${state.proof ? 'Screenshot badlo' : 'Payment ka screenshot upload karo'}</span>
                <input id="kProof" type="file" accept="image/*"></label>
            <img id="kProofImg" class="k-proof-img" alt="" ${state.proof ? `src="${state.proof}"` : 'hidden'}>
        </div>`;
    }

    function viewConfirm() {
        const t = totalsFor(state.items);
        const payName = state.pay === 'upi' ? 'UPI (any UPI app)' : state.pay === 'online' ? 'Online payment (UPI / Card / Net Banking)' : 'Cash on Delivery';
        const gone = state.items.filter(i => !isAvailable(i));
        return `
        <section class="k-sec">
            <h2 class="k-h">Review your order</h2>
            ${deliveringBlock()}
            <div class="k-pm"><div><div class="k-label k-label-sm">PAYMENT METHOD</div><b>${payName}</b></div><button class="k-link" type="button" data-act="goto" data-n="2">Change</button></div>
            ${state.notes.map(n => `<div class="k-note">${esc(n)}</div>`).join('')}
            ${gone.length ? `<div class="k-note bad">${gone.map(g => esc(g.name)).join(', ')} ab available nahi hai. Cart me jaakar hata do.</div>` : ''}
            <div class="k-items">
                ${t.sel.map(i => `
                <div class="k-item">
                    <img src="${esc(i.imageUrl)}" alt="" onerror="this.style.visibility='hidden'">
                    <div><div class="k-item-name">${esc(i.name)}</div>
                    <div class="k-item-meta">Qty: ${i.qty} · ${money(i.price * i.qty)}</div>
                    <div class="k-item-meta">${CFG.freeDeliveryAbove ? 'Delivery by' : 'FREE delivery'} <b>${deliveryDate()}</b></div></div>
                </div>`).join('')}
            </div>
            <div class="k-break">${breakdownHtml(t)}</div>
            ${t.saved > 0 ? `<div class="k-saved">${money(t.saved).replace('.00', '')} saved</div>` : ''}
            ${state.pay === 'upi' ? upiPanel(t) : state.pay === 'online' ? '<div class="k-card k-cod">Abhi <b>' + money(t.order) + '</b> secure online pay karoge (Razorpay).</div>' : '<div class="k-card k-cod">Delivery par <b>' + money(t.order) + '</b> pay karna hoga.</div>'}
            <div class="k-why" id="kWhy"></div>
            <button class="k-btn k-yellow" id="kPlace" type="button" data-act="place">Place your order</button>
            <p class="k-terms">Order place karke aap hamari terms se sehmat hain.</p>
        </section>`;
    }

    function viewDone() {
        const d = state.done;
        return `
        <section class="k-center k-done">
            <div class="k-done-ic">${CHECK}</div>
            <h2 class="k-h">Order placed, thank you!</h2>
            <div class="k-done-id">Order ID: <b>${esc(d.orderId)}</b></div>
            <p class="k-muted">${d.count} item${d.count > 1 ? 's' : ''} · ${money(d.total)} · ${d.pay === 'online' ? 'Paid online' : d.pay === 'upi' ? 'UPI' : 'Cash on Delivery'}</p>
            <p class="k-muted">Expected delivery: <b>${esc(d.date)}</b></p>
            ${d.pay === 'upi' ? '<p class="k-muted">Hum aapka payment verify karke order confirm karenge.</p>' : ''}
            <a class="k-btn k-yellow" href="my-orders.html">View my orders</a>
            <a class="k-btn k-ghost" href="index.html">Continue Shopping</a>
        </section>`;
    }

    function renderStepper() {
        const el = $('kStepper');
        const s = state.step;
        if (s > 3 || !state.ready || !state.userId || !state.items.length) { el.innerHTML = ''; el.hidden = true; return; }
        el.hidden = false;
        const node = (n, label) => {
            const cls = n < s ? 'done' : (n === s ? 'cur' : 'todo');
            return `<button class="k-step ${cls}" type="button" ${n < s ? `data-act="goto" data-n="${n}"` : ''}><span class="k-dot">${n < s ? CHECK : ''}</span><span class="k-lbl">${label}</span></button>`;
        };
        el.innerHTML = node(1, 'Address') + '<i class="k-line"></i>' + node(2, 'Payment') + '<i class="k-line"></i>' + node(3, 'Confirm order');
    }

    function render() {
        const main = $('kMain');
        if (!state.ready) { main.innerHTML = '<div class="k-center"><p class="k-muted">Loading...</p></div>'; renderStepper(); return; }
        if (state.step === 4 && state.done) main.innerHTML = viewDone();
        else if (!state.userId) main.innerHTML = viewBlocked();
        else if (!state.items.length) main.innerHTML = viewEmpty();
        else if (state.step === 1) main.innerHTML = viewAddress();
        else if (state.step === 2) main.innerHTML = viewPayment();
        else main.innerHTML = viewConfirm();
        renderStepper();
        if (state.step === 3) updatePlaceBtn();
        window.scrollTo(0, 0);
    }

    /* ---------------- place order ---------------- */
    function missingForPlace() {
        const m = [];
        const t = totalsFor(state.items);
        if (!t.qty) m.push('Koi available item nahi hai.');
        if (!selectedAddress()) m.push('Address chuno.');
        if (!state.pay) m.push('Payment method chuno.');
        if (state.pay === 'upi') {
            if (!validUtr(state.utr)) m.push('12 ank ka UTR daalo.');
            if (!state.proof) m.push('Payment ka screenshot upload karo.');
        }
        return m;
    }
    function updatePlaceBtn() {
        const b = $('kPlace'); if (!b) return;
        const m = missingForPlace();
        b.disabled = state.placing || m.length > 0;
        b.textContent = state.placing ? 'Placing order...' : 'Place your order';
        const w = $('kWhy'); if (w) w.innerHTML = m.length && !state.placing ? m.map(x => '<div>• ' + esc(x) + '</div>').join('') : '';
    }

    async function placeOrder() {
        if (state.placing) return;
        const miss = missingForPlace();
        if (miss.length) { toast(miss[0]); return; }
        state.placing = true; updatePlaceBtn();
        if (state.pay === 'online') return placeOnline();
        const payload = buildOrderPayload({ items: state.items, address: selectedAddress(), pay: state.pay, utr: state.utr, proof: state.proof, userId: state.userId });
        try {
            const res = await fetch('/api/order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
            let data = {};
            try { data = await res.json(); } catch (e) { data = {}; }
            if (!res.ok || !data.success) throw new Error(data.error || 'Server error');
            onSuccess(data.orderId, payload);
        } catch (e) {
            state.placing = false; updatePlaceBtn();
            toast('Order nahi ho paya. Net check karke dobara try karo.');
        }
    }

        /* ---------------- ONLINE PAYMENT (Razorpay via payment-service) ---------------- */
    // Online payment abhi sirf owner ke liye: ?online=1 se chalu, ?online=0 se band
    function onlineEnabled() {
        try {
            const q = new URLSearchParams(location.search).get('online');
            if (q === '1') localStorage.setItem('pay_online', '1');
            if (q === '0') localStorage.removeItem('pay_online');
            return localStorage.getItem('pay_online') === '1';
        } catch (e) { return false; }
    }
    function psToken() {
        let s = null;
        try { s = JSON.parse(localStorage.getItem('ps_session')); } catch (e) { s = null; }
        if (!s) return '';
        const t = String(s.accessToken || s.access || s.token || (s.tokens && (s.tokens.accessToken || s.tokens.access)) || '');
        try {
            const p = JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
            if (p.exp && p.exp * 1000 < Date.now() + 20000) return '';
        } catch (e) { return ''; }
        return t;
    }
    function loadRazorpay() {
        return new Promise((resolve, reject) => {
            if (window.Razorpay) return resolve();
            const sc = document.createElement('script');
            sc.src = 'https://checkout.razorpay.com/v1/checkout.js';
            sc.onload = () => resolve();
            sc.onerror = () => reject(new Error('Razorpay load nahi hua'));
            document.head.appendChild(sc);
        });
    }
    async function postJson(url, token, body) {
        const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body) });
        let d = {};
        try { d = await r.json(); } catch (e) { d = {}; }
        return { ok: r.ok, status: r.status, data: d };
    }
    async function placeOnline() {
        const fail = (m) => { state.placing = false; updatePlaceBtn(); toast(m); };
        const tok = psToken();
        if (!tok) {
            state.placing = false; updatePlaceBtn();
            try { localStorage.setItem('diwali_return_to', 'checkout.html'); } catch (e) { /* ignore */ }
            toast('Online payment ke liye pehle login karo');
            setTimeout(() => { window.location.href = 'signin.html'; }, 1200);
            return;
        }
        const t = totalsFor(state.items);
        let orderId = '';
        try {
            const o = await postJson('/api/order/online', tok, { items: t.sel.map(i => ({ _id: i._id, qty: i.qty })), address: composeAddress(selectedAddress()), user: state.userId });
            if (!o.ok || !o.data.success) return fail(o.data.error || 'Order nahi bana');
            orderId = o.data.orderId;
            if (Math.abs(Number(o.data.total) - Number(t.order)) > 0.5 && !window.confirm('Total ' + money(o.data.total) + ' hoga (screen par ' + money(t.order) + ' tha). Aage badhein?')) return fail('Payment roki gayi');
            const c = await postJson('/api/payments/create', tok, { orderId });
            if (!c.ok) return fail(c.data.message || 'Payment shuru nahi hui');
            await loadRazorpay();
            await new Promise((resolve, reject) => {
                let got = false;
                const rz = new window.Razorpay({
                    key: c.data.keyId, order_id: c.data.razorpayOrderId, amount: c.data.amount, currency: c.data.currency,
                    name: 'PremifyS Shop', description: 'Order ' + orderId,
                    handler: async (resp) => {
                        got = true;
                        try {
                            const v = await postJson('/api/payments/verify', tok, resp);
                            if (!v.ok || v.data.status !== 'paid') throw new Error(v.data.message || 'Payment verify nahi hui');
                            resolve();
                        } catch (e) { reject(e); }
                    },
                    modal: { ondismiss: () => { if (!got) reject(new Error('cancelled')); } }
                });
                rz.on('payment.failed', () => toast('Payment fail hui, dobara try karo'));
                rz.open();
            });
            onSuccess(orderId, { paymentMethod: 'online' });
        } catch (e) {
            fail(e && e.message === 'cancelled' ? 'Payment cancel ho gayi. Order ' + orderId + ' unpaid hai.' : 'Payment poori nahi hui. Paisa kata ho to Order ' + orderId + ' dikhao.');
        }
    }

    function onSuccess(orderId, payload) {
        const t = totalsFor(state.items);
        if (state.source === 'cart') {                          // kharide hue items cart se hatao
            const bought = new Set(t.sel.map(i => i._id));
            write(CART_KEY, read(CART_KEY, []).filter(i => !bought.has(i._id)));
            write(DESEL_KEY, read(DESEL_KEY, []).filter(id => !bought.has(id)));
        }
        try { localStorage.removeItem(CHECKOUT_KEY); } catch (e) { /* ignore */ }
        state.done = { orderId, total: t.order, count: t.qty, pay: state.pay, date: deliveryDate() };
        state.placing = false; state.step = 4;
        render();
    }

    /* ---------------- server se latest price / stock ---------------- */
    async function refreshFromServer() {
        try {
            const res = await fetch('/api/products?limit=500');
            const all = await res.json();
            if (!Array.isArray(all) || !all.length) return;
            const complete = all.length < 500;
            const map = new Map(all.map(p => [p._id, p]));
            const notes = [];
            state.items.forEach(it => {
                const p = map.get(it._id);
                if (!p) { if (complete) it.unavailable = true; return; }
                if (Number(it.price) !== Number(p.price)) notes.push(`${it.name}: price ${money(it.price)} se ${money(p.price)} ho gaya`);
                ['price', 'oldPrice', 'stock', 'imageUrl', 'name', 'category'].forEach(k => { if (p[k] !== undefined) it[k] = p[k]; });
                if (it.stock != null && Number(it.stock) > 0 && it.qty > Number(it.stock)) { notes.push(`${it.name}: sirf ${Number(it.stock)} bacha hai, quantity kam ki`); it.qty = Number(it.stock); }
            });
            state.notes = notes;
            const co = read(CHECKOUT_KEY, null);
            if (co && Array.isArray(co.items)) { co.items = state.items.map(i => { const c = Object.assign({}, i); delete c.unavailable; return c; }); write(CHECKOUT_KEY, co); }
            if (state.step < 4) render();
        } catch (e) { /* offline: purana data chalega */ }
    }

    /* ---------------- address hint (smart-server) ---------------- */
    let hintT;
    function hintFor(a) {
        clearTimeout(hintT);
        hintT = setTimeout(async () => {
            const el = $('kHint'); if (!el) return;
            if (!/^[1-9]\d{5}$/.test(String(a.pincode || ''))) { el.textContent = ''; return; }
            try {
                const res = await fetch('/api/algo/address/parse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ address: composeAddress(a) }) });
                const d = await res.json();
                el.textContent = d && d.zone ? 'Pincode ' + a.pincode + ': ' + d.zone : '';
            } catch (e) { el.textContent = ''; }
        }, 500);
    }

    /* ---------------- image compress (payment screenshot) ---------------- */
    function compressImage(file) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            const url = URL.createObjectURL(file);
            img.onload = () => {
                const sc = Math.min(1, 900 / Math.max(img.width, img.height));
                const c = document.createElement('canvas');
                c.width = Math.max(1, Math.round(img.width * sc)); c.height = Math.max(1, Math.round(img.height * sc));
                c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
                URL.revokeObjectURL(url);
                resolve(c.toDataURL('image/jpeg', 0.72));
            };
            img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image')); };
            img.src = url;
        });
    }

    /* ---------------- events ---------------- */
    function bind() {
        const main = $('kMain');

        main.addEventListener('click', e => {
            const el = e.target.closest('[data-act]');
            if (!el) return;
            const act = el.dataset.act;
            if (act === 'addr-select') { state.selAddr = el.dataset.id; saveAddresses(); render(); }
            else if (act === 'addr-add') { state.editing = prefillAddress(); state.errors = {}; render(); }
            else if (act === 'addr-edit') { const a = state.addresses.find(x => x.id === el.dataset.id); if (a) { state.editing = Object.assign({}, a); state.errors = {}; render(); } }
            else if (act === 'addr-cancel') { state.editing = null; state.errors = {}; render(); }
            else if (act === 'addr-save') {
                const a = state.editing;
                const er = validateAddress(a);
                state.errors = er;
                if (Object.keys(er).length) { render(); toast('Address me jo laal hai use theek karo.'); return; }
                if (!a.id) { a.id = 'a' + Date.now().toString(36); state.addresses.push(a); }
                else { const i = state.addresses.findIndex(x => x.id === a.id); if (i >= 0) state.addresses[i] = a; }
                state.selAddr = a.id; state.editing = null; state.errors = {};
                saveAddresses();
                state.step = 2; render();
            }
            else if (act === 'addr-deliver') { if (selectedAddress()) { state.step = 2; render(); } }
            else if (act === 'pay-select') { state.pay = el.dataset.v; render(); }
            else if (act === 'pay-continue') { if (state.pay) { state.step = 3; render(); } }
            else if (act === 'goto') { const n = Number(el.dataset.n); if (n >= 1 && n < state.step) { state.step = n; state.editing = null; render(); } }
            else if (act === 'upi-copy') {
                if (navigator.clipboard) navigator.clipboard.writeText(CFG.upiId).then(() => toast('UPI ID copy ho gaya'), () => toast(CFG.upiId));
                else toast(CFG.upiId);
            }
            else if (act === 'place') placeOrder();
        });

        main.addEventListener('input', e => {
            const t = e.target;
            if (t.dataset && t.dataset.f && state.editing) {
                let v = t.value;
                if (t.dataset.f === 'phone') v = v.replace(/\D/g, '').slice(0, 10);
                if (t.dataset.f === 'pincode') v = v.replace(/\D/g, '').slice(0, 6);
                if (v !== t.value) t.value = v;
                state.editing[t.dataset.f] = v;
                if (t.dataset.f === 'pincode') hintFor(state.editing);
            } else if (t.id === 'kUtr') {
                const v = t.value.replace(/\D/g, '').slice(0, 12);
                if (v !== t.value) t.value = v;
                state.utr = v; updatePlaceBtn();
            }
        });

        main.addEventListener('change', async e => {
            const t = e.target;
            if (t.id !== 'kProof') return;
            const f = t.files && t.files[0];
            if (!f) return;
            if (f.size > 12 * 1024 * 1024) { toast('Image bahut badi hai (12MB se kam rakho).'); return; }
            try {
                state.proof = await compressImage(f);
                const img = $('kProofImg'); if (img) { img.src = state.proof; img.hidden = false; }
                const l = $('kProofLbl'); if (l) l.textContent = 'Screenshot badlo';
                updatePlaceBtn();
            } catch (err) { toast('Image padh nahi paya, dusri image try karo.'); }
        });

        $('kStepper').addEventListener('click', e => {
            const el = e.target.closest('[data-act="goto"]');
            if (!el) return;
            const n = Number(el.dataset.n);
            if (n >= 1 && n < state.step) { state.step = n; state.editing = null; render(); }
        });

        $('kBack').onclick = () => {
            if (state.step > 1 && state.step < 4) { state.step -= 1; state.editing = null; render(); }
            else if (state.source === 'buy' && window.history.length > 1) window.history.back();
            else window.location.href = state.step === 4 ? 'index.html' : 'cart.html';
        };
        $('kLogin') && ($('kLogin').onclick = () => { try { localStorage.setItem('diwali_return_to', 'checkout.html'); } catch (e) { /* ignore */ } });
    }

    /* ---------------- boot ---------------- */
    function boot() {
        loadItems();
        loadUser();
        state.ready = true;
        if (state.source === 'buy') $('kCancel').setAttribute('href', 'javascript:history.back()');
        bind();
        render();
        refreshFromServer();
    }

    window.Checkout = { _test: { totalsFor, validateAddress, composeAddress, validUtr, upiLink, buildOrderPayload, state, render, boot } };
    boot();
})();
