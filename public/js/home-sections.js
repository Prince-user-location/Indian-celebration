/* ==========================================================
   HOME SECTIONS (product page ke liye)
   Home page jaisa: Black Friday banner + products, Deals for you,
   aur neeche saare products ka masonry grid.
   main.js is page par load nahi hota, isliye zaroori helpers yahan hain.
   ========================================================== */
(function () {
    'use strict';

    const FALLBACK_IMG = 'https://images.unsplash.com/photo-1605810230434-7631ac76ec81?w=800';

    /* ----- globals jo india-auto.js / cards ko chahiye (agar pehle se na hon) ----- */
    window.defaultBanner = window.defaultBanner || FALLBACK_IMG;
    window.openProductPage = window.openProductPage || function (id) { window.location.href = '/product.html?id=' + id; };
    window.goHome = window.goHome || function () { window.location.href = 'index.html'; };

    function readCart() { try { return JSON.parse(localStorage.getItem('diwali_cart')) || []; } catch (e) { return []; } }
    window.addToCart = window.addToCart || function (id) {
        const p = (window.allProducts || []).find(x => x._id === id);
        if (!p) return;
        if (p.stock <= 0) return alert('Out of Stock!');
        const cart = readCart();
        const ex = cart.find(x => x._id === id);
        if (ex) ex.qty = (ex.qty || 1) + 1; else cart.push(Object.assign({}, p, { qty: 1 }));
        localStorage.setItem('diwali_cart', JSON.stringify(cart));
        alert('✅ Added to Cart!');
    };
    window.buyNowDirect = window.buyNowDirect || function (id) {
        window.addToCart(id);
        window.location.href = 'index.html?checkout=true';
    };

    /* ----- helpers ----- */
    const esc = s => String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const hash = str => { let h = 0; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0; return h; };
    const demoOn = () => !(window.PA_CONFIG && window.PA_CONFIG.demoRatings === false);

    // Asli rating (p.rating) pehle. Na ho to demo (agar PA_CONFIG.demoRatings != false), warna null
    function ratingFor(p) {
        if (p.rating) return { rating: Number(p.rating).toFixed(1), reviews: Number(p.reviewCount || p.reviews || 0) || null };
        if (!demoOn()) return null;
        const h = hash(String(p._id));
        return { rating: (3.8 + (h % 9) / 10).toFixed(1), reviews: 40 + (h % 2000) };
    }

    function discountOf(p) {
        const old = p.oldPrice || p.price;
        return Math.max(0, Math.round(((old - p.price) / old) * 100) || 0);
    }

    /* ----- product card (home jaisa, bina buttons ke) ----- */
    function cardHtml(p, isBest) {
        const st = ratingFor(p);
        const old = p.oldPrice || p.price;
        const off = discountOf(p);
        const media = p.mediaType === 'video'
            ? `<video src="${esc(p.imageUrl)}" class="card-video" autoplay muted loop playsinline></video>`
            : `<img src="${esc(p.imageUrl)}" class="card-img" loading="lazy" onerror="this.src='${window.defaultBanner}'">`;
        const star = '<svg viewBox="0 0 24 24"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>';
        return `
            <div class="card" style="align-self:start;">
                <div class="card-img-container" onclick="openProductPage('${p._id}')">
                    ${media}
                    ${isBest ? '<div class="best-seller-tag">Best seller</div>' : ''}
                </div>
                <div class="card-details" onclick="openProductPage('${p._id}')">
                    <div class="brand-name">${esc(p.category ? p.category.replace('_', ' ') : 'Indian')}</div>
                    <div class="card-title">${esc(p.name)}</div>
                    ${st ? `<div class="rating-row"><div class="rating">${st.rating} ${star}</div>${st.reviews ? `<span class="review-count">(${st.reviews})</span>` : ''}</div>` : ''}
                    <div class="price-row"><span class="price">₹${p.price}</span>${off > 0 ? `<span class="old-price">₹${old}</span><span class="discount">(${off}% off)</span>` : ''}</div>
                    ${p.stock <= 0 ? '<div class="oos-label">Out of stock</div>' : ''}
                </div>
            </div>`;
    }

    /* ----- Black Friday banner + products (blackfriday.css) ----- */
    function blackFriday(products, settings) {
        settings = settings || {};
        const title = settings.dealBannerTitle || 'Black Friday Shopping';
        const ids = settings.dealBannerProductIds
            ? String(settings.dealBannerProductIds).split(',').map(x => x.trim()).filter(Boolean) : [];
        const list = ids.length > 0 ? products.filter(p => ids.includes(p._id)) : products.slice(0, 6);
        if (!list.length) return '';
        return `
            <div class="bf2-section">
                <div class="bf2-header">
                    <div class="bf2-title">${esc(title)}</div>
                    <div class="bf2-badge" aria-hidden="true"><span>BLACK</span><span>FRIDAY</span><span>SALE</span></div>
                </div>
                <div class="bf2-scroll">
                    ${list.map(p => {
                        const off = discountOf(p);
                        const label = off > 0 ? `Min. ${off}% Off` : `Just ₹${p.price}`;
                        return `
                            <div class="bf2-item" onclick="openProductPage('${p._id}')">
                                <div class="bf2-card">
                                    <div class="bf2-img-wrap"><img src="${esc(p.imageUrl)}" loading="lazy" onerror="this.src='${window.defaultBanner}'"></div>
                                    <div class="bf2-strip">${label}</div>
                                </div>
                                <div class="bf2-name">${esc(p.name)}</div>
                            </div>`;
                    }).join('')}
                </div>
            </div>`;
    }

    /* ----- Deals for you (india-auto.js ka apna function) ----- */
    function deals(products) {
        if (typeof window.getAmazonAutoHTML !== 'function') return '';
        try { return window.getAmazonAutoHTML(products) || ''; }
        catch (e) { console.error('Deals section error:', e); return ''; }
    }

    /* ----- Saare products: home jaisa masonry grid ----- */
    function moreProducts(products, title) {
        const list = products.filter(p => p.category !== 'minutes' && p.category !== 'value365');
        if (!list.length) return '';
        return `
            <div class="section-title">${esc(title || 'More to explore')}</div>
            <div class="grid">${list.map((p, i) => cardHtml(p, i === 1)).join('')}</div>`;
    }

    window.HomeSections = { cardHtml, blackFriday, deals, moreProducts, ratingFor, discountOf };
})();
