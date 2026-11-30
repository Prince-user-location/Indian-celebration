/* ==========================================================
   PRODUCT PAGE - AMAZON STYLE EXTRAS
   Product page par ye sab add karta hai:
   Limited time deal + bada price, M.R.P., UPI cashback, Offers,
   FREE delivery + countdown, Deliver to, In stock, Quantity,
   Add to cart / Buy Now, Seller table, Wish List, Shop with confidence,
   GST box, Competitively priced item, Report issue, You might also like,
   upar Details/Explore tabs aur neeche sticky Add to Cart bar.

   Kaise lagayein:
   1) product.html me jahan ye sab dikhana ho wahan:  <div id="amazon-extras"></div>
   2) </body> se pehle:  <script src="js/product-amazon.js"></script>
   ========================================================== */
(function () {
    'use strict';

    /* ---------- Yahan apni shop ke hisaab se badlo ---------- */
    const DEFAULTS = {
        brand: 'Indian Celebration',
        cashback: 25,                         // UPI cashback (0 = band)
        cashbackMinPrice: 100,                // is price se upar hi dikhega
        dealMinDiscount: 20,                  // itne % se zyada discount par "Limited time deal"
        deliveryDays: 3,
        deliveryNote: 'Limited Period Festive Offer.',
        shipsFrom: 'Indian Celebration',
        soldBy: 'Indian Celebration',
        packaging: 'Ships in product packaging',
        giftOptions: 'Available at checkout',
        trust: [                              // icon: truck | cod | lock | support | return | shield | check
            { icon: 'truck', text: 'Free Delivery' },
            { icon: 'cod', text: 'Pay on Delivery' },
            { icon: 'lock', text: 'Secure Payment' },
            { icon: 'support', text: 'Customer Support' }
        ],
        offers: null,                         // [{title, highlight, sub, note}] se apne offers do
        stickyBar: true,
        demoRatings: true,                    // true = jin products ki asli rating nahi hai unke liye demo stars dikhao; false = chhupa do
        cartKey: 'diwali_cart'
    };
    const CFG = Object.assign({}, DEFAULTS, window.PA_CONFIG || {});

    /* ---------- SVG icons (emoji nahi) ---------- */
    const SVG = (inner, cls) => `<svg class="${cls || 'pa-ic'}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
    const ICONS = {
        truck: SVG('<path d="M1.5 6h12v10h-12z"/><path d="M13.5 9h4l3.5 3.5V16h-7.5z"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>'),
        cod: SVG('<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M6 9.5v.01M18 14.5v.01"/>'),
        lock: SVG('<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
        support: SVG('<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="2.5" y="14" width="4" height="6" rx="1.5"/><rect x="17.5" y="14" width="4" height="6" rx="1.5"/><path d="M20 20c0 1.6-2 2-5 2"/>'),
        return: SVG('<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>'),
        shield: SVG('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>'),
        check: SVG('<path d="M5 12l5 5 9-10"/>')
    };
    const PIN = SVG('<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>', 'pa-pin');
    const CHECK_SM = SVG('<path d="M5 12l5 5 9-10"/>', 'pa-chk');
    const FLAG = SVG('<path d="M5 21V4"/><path d="M5 4h12l-2 4 2 4H5"/>', 'pa-flag');
    const CHEV_DOWN = SVG('<path d="M6 9l6 6 6-6"/>', 'pa-chev-d');
    const ARROW_UP = SVG('<path d="M12 19V5"/><path d="M5 12l7-7 7 7"/>', 'pa-up-ic');

    /* ---------- helpers ---------- */
    const esc = s => String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const rupee = n => Number(n || 0).toLocaleString('en-IN');
    const hash = str => { let h = 0; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0; return h; };
    const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

    function statsFor(p) {       // asli rating (p.rating / p.reviewCount) pehle; warna demo (agar on ho)
        if (p.rating) return { rating: Number(p.rating), reviews: Number(p.reviewCount || p.reviews || 0) || null };
        if (!CFG.demoRatings) return null;
        const h = hash(String(p._id));
        return { rating: (3.8 + (h % 9) / 10), reviews: 40 + (h % 4800) };
    }
    function stars(r) {
        const full = Math.round(r);
        return '★'.repeat(full) + '☆'.repeat(5 - full);
    }
    function discountOf(p) {
        const old = p.oldPrice || p.price;
        return Math.max(0, Math.round(((old - p.price) / old) * 100) || 0);
    }

    function getCart() { try { return JSON.parse(localStorage.getItem(CFG.cartKey)) || []; } catch (e) { return []; } }
    function addToCart(p, qty) {
        const cart = getCart();
        const ex = cart.find(x => x._id === p._id);
        if (ex) ex.qty = (ex.qty || 1) + qty; else cart.push(Object.assign({}, p, { qty }));
        localStorage.setItem(CFG.cartKey, JSON.stringify(cart));
    }

    function toast(msg, linkText, href) {
        let t = document.getElementById('pa-toast');
        if (!t) { t = document.createElement('div'); t.id = 'pa-toast'; t.className = 'pa-toast'; document.body.appendChild(t); }
        t.innerHTML = `<span>${esc(msg)}</span>${linkText ? `<a href="${href}">${esc(linkText)}</a>` : ''}`;
        t.classList.add('show');
        clearTimeout(toast._t);
        toast._t = setTimeout(() => t.classList.remove('show'), 3200);
    }

    /* ---------- data ---------- */
    async function loadProducts() {
        const res = await fetch('/api/products?limit=200');
        const data = await res.json();
        return Array.isArray(data) ? data : [];
    }

    /* ---------- render pieces ---------- */
    function priceBlock(p) {
        const off = discountOf(p);
        const old = p.oldPrice || p.price;
        const cb = Number(CFG.cashback) || 0;
        const showCb = cb > 0 && p.price >= CFG.cashbackMinPrice;
        return `
            <div class="pa-section" id="pa-details">
                ${off >= CFG.dealMinDiscount ? '<div class="pa-deal-badge">Limited time deal</div>' : ''}
                <div class="pa-price-row">
                    ${off > 0 ? `<span class="pa-off">-${off}%</span>` : ''}
                    <span class="pa-price"><sup>₹</sup>${rupee(p.price)}</span>
                    <button class="pa-pill" id="pa-hist-btn" type="button">Price history</button>
                </div>
                ${off > 0 ? `<div class="pa-mrp">M.R.P.: <s>₹${rupee(old)}</s></div>` : ''}
                ${showCb ? `
                    <p class="pa-upi">Pay <s>₹${rupee(p.price)}.00</s> <b class="pa-red">₹${rupee(p.price - cb)}.00</b> (₹${cb} cashback) for this order with UPI.</p>` : ''}
                <div class="pa-fulfilled">${CHECK_SM} ${esc(CFG.brand)} Fulfilled</div>
                <div class="pa-tax">Inclusive of all taxes</div>
            </div>`;
    }

    function offersBlock(p) {
        let offers = CFG.offers;
        if (!offers) {
            const cb = Number(CFG.cashback) || 0;
            offers = [];
            if (cb > 0 && p.price >= CFG.cashbackMinPrice) {
                offers.push({ title: `Buy for ₹${rupee(p.price)} +`, highlight: `₹${cb}`, tail: 'cashback', sub: 'UPI', note: `Save ₹${cb} as cashback` });
            }
            offers.push({ title: 'Festive offer', highlight: 'FREE', tail: 'delivery', sub: 'On this order', note: 'Limited period offer' });
        }
        if (!offers.length) return '';
        return `
            <div class="pa-section pa-offers">
                <h3 class="pa-h">Offers</h3>
                <div class="pa-offer-scroll">
                    ${offers.map(o => `
                        <div class="pa-offer-card">
                            <div class="pa-offer-title">${esc(o.title)} ${o.highlight ? `<mark>${esc(o.highlight)}</mark>` : ''} ${esc(o.tail || '')}</div>
                            <div class="pa-offer-sub">${esc(o.sub || '')}</div>
                            <div class="pa-offer-note">${esc(o.note || '')}</div>
                        </div>`).join('')}
                </div>
            </div>`;
    }

    function deliveryDateText() {
        const d = new Date(Date.now() + CFG.deliveryDays * 86400000);
        return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
    }
    function countdownText() {
        const now = new Date();
        const end = new Date(now); end.setHours(24, 0, 0, 0);
        const mins = Math.max(0, Math.floor((end - now) / 60000));
        return `${Math.floor(mins / 60)} hrs ${mins % 60} mins`;
    }
    function locationText() {
        const saved = localStorage.getItem('user_location');
        if (!saved) return 'Select delivery location';
        const parts = String(saved).split(' - ');
        return `Deliver to ${parts[0].trim()}${parts[1] ? ' ' + parts[1].trim() : ''}`;
    }

    function buyBox(p) {
        const stock = Number(p.stock);
        const inStock = isNaN(stock) ? true : stock > 0;
        const maxQty = inStock ? Math.min(10, isNaN(stock) ? 10 : stock) : 0;
        let stockHtml;
        if (!inStock) stockHtml = '<div class="pa-stock out">Currently unavailable</div>';
        else if (!isNaN(stock) && stock <= 5) stockHtml = `<div class="pa-stock low">Only ${stock} left in stock - order soon.</div>`;
        else stockHtml = '<div class="pa-stock">In stock</div>';

        return `
            <div class="pa-section pa-buy">
                <p class="pa-delivery">FREE delivery <b>${deliveryDateText()}</b>. ${esc(CFG.deliveryNote)} Order within <span class="pa-green" id="pa-countdown">${countdownText()}</span>. <a class="pa-link" href="help.html">Details</a></p>
                <a class="pa-deliver-to" href="index.html" id="pa-loc">${PIN} ${esc(locationText())}</a>
                ${stockHtml}
                ${inStock ? `
                <label class="pa-qty-wrap">
                    <span>Quantity:</span>
                    <select id="pa-qty" class="pa-qty">${Array.from({ length: maxQty }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('')}</select>
                </label>
                <button class="pa-btn pa-btn-cart" id="pa-add" type="button">Add to cart</button>
                <button class="pa-btn pa-btn-buy" id="pa-buy" type="button">Buy Now</button>` : ''}
                <table class="pa-seller">
                    <tr><td>Ships from</td><td>${esc(CFG.shipsFrom)}</td></tr>
                    <tr><td>Sold by</td><td class="pa-link">${esc(CFG.soldBy)}</td></tr>
                    <tr><td>Packaging</td><td class="pa-link">${esc(CFG.packaging)}</td></tr>
                    <tr><td>Gift options</td><td class="pa-link">${esc(CFG.giftOptions)}</td></tr>
                </table>
                <h3 class="pa-h pa-h-sm">Save this item</h3>
                <button class="pa-btn pa-btn-wish" id="pa-wish" type="button">Add to Wish List</button>
            </div>`;
    }

    function confidenceBlock() {
        const list = CFG.trust || [];
        if (!list.length) return '';
        return `
            <div class="pa-section">
                <h3 class="pa-h">Shop with confidence</h3>
                <div class="pa-conf-grid" id="pa-conf">
                    ${list.map((t, i) => `<div class="pa-conf-item${i >= 4 ? ' pa-hidden' : ''}"><span class="pa-conf-ic">${ICONS[t.icon] || t.icon || ICONS.check}</span><span class="pa-link">${esc(t.text)}</span></div>`).join('')}
                </div>
                ${list.length > 4 ? '<button class="pa-more" id="pa-conf-more" type="button">${CHEV_DOWN} See more</button>' : ''}
            </div>`;
    }

    function gstBlock() {
        return `
            <div class="pa-section">
                <h3 class="pa-h-md">Save up to 15% with business pricing and GST input tax credit.</h3>
                <div class="pa-gst-row">
                    <input id="pa-gst" class="pa-input" type="text" maxlength="15" placeholder="GST number" autocapitalize="characters">
                    <button class="pa-btn-sm" id="pa-gst-btn" type="button">Submit</button>
                </div>
                <div class="pa-gst-msg" id="pa-gst-msg"></div>
            </div>`;
    }

    function competitiveBlock(p, all) {
        const pool = all.filter(x => x._id !== p._id && x.category === p.category && x.imageUrl && x.mediaType !== 'video');
        if (!pool.length) return '';
        pool.sort((a, b) => Math.abs(a.price - p.price) - Math.abs(b.price - p.price));
        const c = pool[0];
        const st = statsFor(c);
        return `
            <div class="pa-section">
                <h3 class="pa-h">Competitively priced item</h3>
                <a class="pa-comp" href="/product.html?id=${c._id}">
                    <img src="${esc(c.imageUrl)}" alt="" onerror="this.style.visibility='hidden'">
                    <div>
                        <div class="pa-comp-title">${esc(c.name)}</div>
                        ${st ? `<div class="pa-rate"><span class="pa-stars">${stars(st.rating)}</span>${st.reviews ? ` <span class="pa-muted">(${rupee(st.reviews)})</span>` : ''}</div>` : ''}
                        <div class="pa-comp-price">₹ ${rupee(c.price)}.00</div>
                    </div>
                </a>
                <a class="pa-report" href="help.html">${FLAG} Report an issue with this product</a>
            </div>`;
    }

    function alsoLikeBlock(p, all) {
        const same = all.filter(x => x._id !== p._id && x.category === p.category);
        const others = all.filter(x => x._id !== p._id && x.category !== p.category);
        const list = same.concat(others).filter(x => x.imageUrl && x.mediaType !== 'video').slice(0, 10);
        if (!list.length) return '';
        return `
            <div class="pa-section" id="pa-explore">
                <h3 class="pa-h">You might also like <span class="pa-sponsored">Suggested</span></h3>
                <div class="pa-also-scroll">
                    ${list.map(x => {
                        const st = statsFor(x);
                        const off = discountOf(x);
                        return `
                        <a class="pa-also-card" href="/product.html?id=${x._id}">
                            <div class="pa-also-img"><img src="${esc(x.imageUrl)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'"></div>
                            <div class="pa-also-title">${esc(x.name)}</div>
                            ${st ? `<div class="pa-rate"><span class="pa-stars">${stars(st.rating)}</span></div>${st.reviews ? `<div class="pa-muted">${rupee(st.reviews)} reviews</div>` : ''}` : ''}
                            ${off >= CFG.dealMinDiscount ? '<span class="pa-deal-badge pa-deal-sm">Limited time deal</span>' : ''}
                            <div class="pa-also-price">${off > 0 ? `<span class="pa-off pa-off-sm">-${off}%</span>` : ''}<span class="pa-also-p"><sup>₹</sup>${rupee(x.price)}</span></div>
                        </a>`;
                    }).join('')}
                </div>
            </div>`;
    }

    function tabsBar() {
        const hasReviews = !!document.getElementById('reviews');
        return `
            <div class="pa-tabs" id="pa-tabs">
                <a data-go="pa-details">Details</a>
                <a data-go="pa-explore">Explore</a>
                ${hasReviews ? '<a data-go="reviews">Reviews</a>' : ''}
                <button class="pa-up" id="pa-up" type="button" aria-label="Upar jao">${ARROW_UP}</button>
            </div>`;
    }

    function stickyBar() {
        return `<div class="pa-stickybar" id="pa-sticky"><button class="pa-btn pa-btn-cart" id="pa-sticky-add" type="button">Add to Cart</button></div>`;
    }

    function historySheet(p) {
        const old = p.oldPrice || p.price;
        return `
            <div class="pa-sheet-bg" id="pa-sheet" hidden>
                <div class="pa-sheet">
                    <h3 class="pa-h">Price details</h3>
                    <div class="pa-sheet-row"><span>Current price</span><b>₹${rupee(p.price)}</b></div>
                    <div class="pa-sheet-row"><span>M.R.P.</span><b>₹${rupee(old)}</b></div>
                    <div class="pa-sheet-row"><span>You save</span><b class="pa-green">₹${rupee(Math.max(0, old - p.price))} (${discountOf(p)}%)</b></div>
                    <button class="pa-btn pa-btn-cart" id="pa-sheet-close" type="button">Close</button>
                </div>
            </div>`;
    }

    /* ---------- events ---------- */
    function wire(root, p) {
        const $ = id => document.getElementById(id);
        const qty = () => Math.max(1, parseInt(($('pa-qty') || {}).value, 10) || 1);

        const add = () => { addToCart(p, qty()); toast('Added to cart', 'Go to cart', 'index.html?cart=true'); };
        const buy = () => { addToCart(p, qty()); window.location.href = 'index.html?checkout=true'; };
        if ($('pa-add')) $('pa-add').onclick = add;
        if ($('pa-buy')) $('pa-buy').onclick = buy;
        if ($('pa-sticky-add')) $('pa-sticky-add').onclick = add;

        // Wish list (format: ids ki list; agar tera purana code objects rakhta hai to dono samajhta hai)
        const user = (() => { try { return JSON.parse(localStorage.getItem('currentUser')); } catch (e) { return null; } })();
        const wBtn = $('pa-wish');
        if (wBtn) {
            const key = user ? 'wishlist_' + user.email : null;
            const read = () => { try { return JSON.parse(localStorage.getItem(key)) || []; } catch (e) { return []; } };
            const has = () => read().some(w => w === p._id || (w && w._id === p._id));
            const paint = () => { wBtn.innerHTML = has() ? `${CHECK_SM} Added to Wish List` : 'Add to Wish List'; };
            if (key) paint();
            wBtn.onclick = () => {
                if (!key) { window.location.href = 'index.html?login=true'; return; }
                const list = read();
                if (has()) {
                    localStorage.setItem(key, JSON.stringify(list.filter(w => !(w === p._id || (w && w._id === p._id)))));
                } else {
                    list.push(p._id);
                    localStorage.setItem(key, JSON.stringify(list));
                }
                paint();
            };
        }

        // Price details sheet
        const sheet = $('pa-sheet');
        if ($('pa-hist-btn') && sheet) {
            $('pa-hist-btn').onclick = () => { sheet.hidden = false; };
            $('pa-sheet-close').onclick = () => { sheet.hidden = true; };
            sheet.onclick = e => { if (e.target === sheet) sheet.hidden = true; };
        }

        // Shop with confidence: See more
        const more = $('pa-conf-more');
        if (more) more.onclick = () => {
            root.querySelectorAll('.pa-conf-item.pa-hidden').forEach(el => el.classList.remove('pa-hidden'));
            more.remove();
        };

        // GST
        const gstBtn = $('pa-gst-btn');
        if (gstBtn) {
            const saved = localStorage.getItem('gst_number');
            if (saved) { $('pa-gst').value = saved; }
            gstBtn.onclick = () => {
                const v = $('pa-gst').value.trim().toUpperCase();
                const ok = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(v);
                const msg = $('pa-gst-msg');
                msg.className = 'pa-gst-msg ' + (ok ? 'ok' : 'err');
                if (ok) { localStorage.setItem('gst_number', v); msg.textContent = 'GST number save ho gaya.'; }
                else msg.textContent = 'Sahi 15 akshar ka GST number daalo.';
            };
        }

        // Countdown har minute
        setInterval(() => { const c = $('pa-countdown'); if (c) c.textContent = countdownText(); }, 30000);

        // Tabs + up arrow
        const tabs = $('pa-tabs');
        document.querySelectorAll('#pa-tabs [data-go]').forEach(a => {
            a.onclick = () => {
                const el = document.getElementById(a.getAttribute('data-go'));
                if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
            };
        });
        if ($('pa-up')) $('pa-up').onclick = () => window.scrollTo({ top: 0, behavior: 'smooth' });
        const links = Array.from(document.querySelectorAll('#pa-tabs [data-go]'));
        const onScroll = () => {
            if (tabs) tabs.classList.toggle('show', window.scrollY > 320);
            const hh = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--pdp-header-h'), 10) || 0;
            const offset = hh + 80;
            let active = null;
            links.forEach(a => {
                const el = document.getElementById(a.getAttribute('data-go'));
                if (el && el.getBoundingClientRect().top <= offset) active = a;
            });
            links.forEach(a => a.classList.toggle('active', a === active));
        };
        window.addEventListener('scroll', onScroll, { passive: true });
        onScroll();

        // Sticky Add to Cart: tab dikhao jab upar wala button screen se bahar ho
        const main = $('pa-add');
        const bar = $('pa-sticky');
        if (bar && main && 'IntersectionObserver' in window) {
            new IntersectionObserver(entries => {
                const e = entries[0];
                bar.classList.toggle('show', !e.isIntersecting && e.boundingClientRect.top < 0);
            }).observe(main);
        }
    }

    /* ---------- render / init ---------- */
    function renderInto(mount, p, all) {
        if (!mount || !p) return;
        mount.innerHTML = `
            <div class="pa-wrap">
                ${priceBlock(p)}
                ${offersBlock(p)}
                ${buyBox(p)}
                ${confidenceBlock()}
                ${gstBlock()}
                ${competitiveBlock(p, all)}
                ${alsoLikeBlock(p, all)}
            </div>
            ${tabsBar()}
            ${CFG.stickyBar ? stickyBar() : ''}
            ${historySheet(p)}
        `;
        wire(mount, p);
    }
    // product.html (naya) isko khud call karta hai: ProductAmazon.render(mount, product, allProducts)
    window.ProductAmazon = { render: renderInto };

    async function autoInit() {
        const id = new URLSearchParams(window.location.search).get('id');
        if (!id) return;
        let mount = document.getElementById('amazon-extras');
        if (!mount) {
            mount = document.createElement('div');
            mount.id = 'amazon-extras';
            const nav = document.querySelector('.bottom-nav');
            if (nav && nav.parentNode) nav.parentNode.insertBefore(mount, nav); else document.body.appendChild(mount);
        }
        let all = [];
        try { all = await loadProducts(); } catch (e) { console.error('Products load error:', e); return; }
        const p = all.find(x => x._id === id);
        if (p) renderInto(mount, p, all);
    }

    if (!window.PA_MANUAL) {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoInit);
        else autoInit();
    }
})();
