/* ==========================================================
   PRODUCT PAGE (Amazon style)
   Data ek hi baar load hota hai, phir sab sections bante hain:
   gallery, title, price/buy box (product-amazon.js), Additional details,
   How to use, From the brand, Reviews, variations/discover (product-extras.js),
   aur home jaisa Black Friday + Deals for you + saare products.

   Product ke extra fields (DB / admin me daaloge to dikhenge):
     specs        : [{key, value}] ya {key: value}      -> "Features & Specs"
     itemDetails  : [{key, value}] ya {key: value}      -> "Item details"
     highlights   : ["point 1", "point 2"]              -> "About this item"
     howToUse     : "Step 1: ... Step 2: ..."           -> "How to use"
     brandImages  : ["url", "url"]                      -> "From the brand"
     reviews      : [{name, rating, text}]              -> Ratings & Reviews
     rating, reviewCount                                -> asli rating
   ========================================================== */
(function () {
    'use strict';

    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const rupee = n => Number(n || 0).toLocaleString('en-IN');

    const id = new URLSearchParams(window.location.search).get('id');
    if (!id) { alert('Product ID not found!'); window.location.href = 'index.html'; return; }
    window.currentProductId = id;

    const CHEV = '<svg class="pdp-chev" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6"/></svg>';

    /* ---------------- header (back + search) ---------------- */
    function initHeader() {
        let ok = false;
        if (typeof window.renderSearchBar === 'function') {
            try { window.renderSearchBar('search-bar-container'); ok = !!$('search-bar-container').children.length; } catch (e) { ok = false; }
        }
        if (!ok) {
            $('search-bar-container').innerHTML =
                '<div class="pdp-fallback-search" onclick="window.location.href=\'index.html\'">Search for Products...</div>';
        }
    }

    // Header ka rang product image se
    function tintHeader(url) {
        if (!url) return;
        const probe = new Image();
        probe.crossOrigin = 'anonymous';
        probe.onload = () => {
            try {
                const c = document.createElement('canvas'); c.width = c.height = 16;
                const ctx = c.getContext('2d', { willReadFrequently: true });
                ctx.drawImage(probe, 0, 0, 16, 16);
                const d = ctx.getImageData(0, 0, 16, 16).data;
                let r = 0, g = 0, b = 0, n = 0;
                for (let i = 0; i < d.length; i += 4) {
                    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
                    if (lum < 25 || lum > 240) continue;
                    r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
                }
                if (!n) return;
                $('pdpHeader').style.setProperty('--pdp-tint',
                    `color-mix(in srgb, rgb(${Math.round(r / n)}, ${Math.round(g / n)}, ${Math.round(b / n)}) 42%, #ffffff)`);
            } catch (e) { /* cross-origin: default rang rahega */ }
        };
        probe.src = url;
    }

    /* ---------------- gallery + title ---------------- */
    function populate(p) {
        $('mainProductImg').src = p.imageUrl || 'https://via.placeholder.com/300';

        const thumbs = $('thumbContainer');
        thumbs.innerHTML = '';
        let images = [p.imageUrl];
        if (p.additionalImages && p.additionalImages.length) images = images.concat(p.additionalImages);
        if (images.length > 1) {
            images.forEach((src, i) => {
                const t = document.createElement('img');
                t.src = src;
                t.className = 'thumb-img' + (i === 0 ? ' active' : '');
                t.onclick = () => {
                    $('mainProductImg').src = src;
                    document.querySelectorAll('.thumb-img').forEach(x => x.classList.remove('active'));
                    t.classList.add('active');
                };
                thumbs.appendChild(t);
            });
        } else {
            thumbs.style.display = 'none';
        }

        const brand = p.brand || (p.category ? p.category.replace('_', ' ') : 'Indian Celebration');
        $('pBrand').textContent = 'Visit the ' + brand.replace(/\b\w/g, c => c.toUpperCase()) + ' Store';
        $('pTitle').textContent = p.name;

        const st = window.HomeSections ? HomeSections.ratingFor(p) : null;
        const row = $('pRatingRow');
        if (st) {
            const full = Math.round(Number(st.rating));
            row.innerHTML = `<span class="pdp-rate-num">${st.rating}</span><span class="pdp-stars">${'★'.repeat(full)}${'☆'.repeat(5 - full)}</span>${st.reviews ? `<span class="pdp-rate-count">(${rupee(st.reviews)})</span>` : ''}`;
        } else {
            row.style.display = 'none';
        }
    }

    /* ---------------- Additional details / How to use / From the brand ---------------- */
    function rowsFrom(v) {
        if (!v) return [];
        if (Array.isArray(v)) {
            return v.map(x => Array.isArray(x) ? { k: x[0], v: x[1] } : { k: x && (x.key || x.name), v: x && (x.value || x.val) })
                .filter(r => r.k && r.v != null && r.v !== '');
        }
        if (typeof v === 'object') return Object.keys(v).map(k => ({ k, v: v[k] }));
        return [];
    }

    function tableHtml(rows) {
        if (!rows.length) return '';
        const more = rows.length > 5;
        return `
            <table class="pdp-table${more ? ' collapsed' : ''}">
                ${rows.map(r => `<tr><td>${esc(r.k)}</td><td>${esc(r.v)}</td></tr>`).join('')}
            </table>
            ${more ? '<button class="pa-more pdp-see-more" type="button"><svg class="pa-chev-d" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg> See more</button>' : ''}`;
    }

    function moreInfo(p) {
        const specs = rowsFrom(p.specs);
        let items = rowsFrom(p.itemDetails);
        if (!items.length) {
            const old = p.oldPrice || p.price;
            items = [
                { k: 'Category', v: p.category ? p.category.replace('_', ' ') : 'General' },
                { k: 'M.R.P.', v: '₹' + rupee(old) },
                { k: 'Price', v: '₹' + rupee(p.price) },
                { k: 'Availability', v: (p.stock > 0 || p.stock == null) ? 'In stock' : 'Currently unavailable' }
            ];
        }
        let about = [];
        if (Array.isArray(p.highlights) && p.highlights.length) about = p.highlights.map(String);
        else if (p.description) about = String(p.description).split(/\r?\n+/).map(s => s.trim()).filter(Boolean);

        const tabs = [];
        if (specs.length) tabs.push({ key: 'specs', label: 'Features & Specs', html: tableHtml(specs) });
        tabs.push({ key: 'items', label: 'Item details', html: tableHtml(items) });
        if (about.length) tabs.push({ key: 'about', label: 'About this item', html: `<ul class="pdp-about">${about.map(a => `<li>${esc(a)}</li>`).join('')}</ul>` });

        let html = `
            <section class="pdp-acc open" id="pdp-additional">
                <button class="pdp-acc-head" type="button"><span>Additional details</span>${CHEV}</button>
                <div class="pdp-acc-body">
                    <div class="pdp-chips">
                        ${tabs.map((t, i) => `<button class="pdp-chip${i === 0 ? ' active' : ''}" data-tab="${t.key}" type="button">${t.label}</button>`).join('')}
                    </div>
                    ${tabs.map((t, i) => `<div class="pdp-panel${i === 0 ? ' active' : ''}" data-panel="${t.key}">${t.html}</div>`).join('')}
                </div>
            </section>`;

        const how = p.howToUse ? String(p.howToUse).trim() : '';
        if (how) {
            html += `
            <section class="pdp-acc open" id="pdp-how">
                <button class="pdp-acc-head" type="button"><span>How to use</span>${CHEV}</button>
                <div class="pdp-acc-body"><p class="pdp-how-text">${esc(how)}</p></div>
            </section>`;
        }

        const imgs = (Array.isArray(p.brandImages) && p.brandImages.length) ? p.brandImages
            : (Array.isArray(p.additionalImages) ? p.additionalImages : []);
        if (imgs.length) {
            const bTabs = [{ key: 'gallery', label: 'Highlights' }];
            if (how) bTabs.push({ key: 'how', label: 'How to Use' });
            html += `
            <section class="pdp-brand" id="pdp-brand">
                <h3 class="pa-h pdp-brand-h">From the brand</h3>
                <div class="pdp-brand-tabs">
                    ${bTabs.map((t, i) => `<button class="pdp-brand-tab${i === 0 ? ' active' : ''}" data-btab="${t.key}" type="button">${t.label}</button>`).join('')}
                </div>
                <div class="pdp-brand-panel active" data-bpanel="gallery">
                    ${imgs.map(u => `<img src="${esc(u)}" alt="" loading="lazy" onerror="this.style.display='none'">`).join('')}
                </div>
                ${how ? `<div class="pdp-brand-panel" data-bpanel="how"><p class="pdp-how-text">${esc(how)}</p></div>` : ''}
            </section>`;
        }

        const mount = $('pdp-more');
        mount.innerHTML = html;

        // accordion open/close
        mount.querySelectorAll('.pdp-acc-head').forEach(h => {
            h.onclick = () => h.parentElement.classList.toggle('open');
        });
        // chips
        mount.querySelectorAll('.pdp-chip').forEach(c => {
            c.onclick = () => {
                mount.querySelectorAll('.pdp-chip').forEach(x => x.classList.toggle('active', x === c));
                mount.querySelectorAll('.pdp-panel').forEach(x => x.classList.toggle('active', x.dataset.panel === c.dataset.tab));
            };
        });
        // see more
        mount.querySelectorAll('.pdp-see-more').forEach(b => {
            b.onclick = () => { const t = b.previousElementSibling; if (t) t.classList.remove('collapsed'); b.remove(); };
        });
        // brand tabs
        mount.querySelectorAll('.pdp-brand-tab').forEach(t => {
            t.onclick = () => {
                mount.querySelectorAll('.pdp-brand-tab').forEach(x => x.classList.toggle('active', x === t));
                mount.querySelectorAll('.pdp-brand-panel').forEach(x => x.classList.toggle('active', x.dataset.bpanel === t.dataset.btab));
            };
        });
    }

    /* ---------------- Ratings & Reviews (sirf asli data) ---------------- */
    function reviewsBlock(p) {
        const list = Array.isArray(p.reviews) ? p.reviews.filter(r => r && r.text) : [];
        let body;
        if (list.length) {
            body = list.map(r => `
                <div class="pdp-review">
                    <div class="pdp-review-user">${esc(r.name || 'Customer')} <span class="pdp-verified"><svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg></span></div>
                    ${r.rating ? `<div class="pdp-stars">${'★'.repeat(Math.round(r.rating))}${'☆'.repeat(5 - Math.round(r.rating))}</div>` : ''}
                    <div class="pdp-review-text">${esc(r.text)}</div>
                </div>`).join('');
        } else {
            body = '<div class="pdp-empty">Abhi is product par koi review nahi hai.</div>';
        }
        $('reviews').innerHTML = `<h3 class="pa-h">Ratings &amp; Reviews</h3>${body}`;
    }

    /* ---------------- Home jaisa content ---------------- */
    function renderHome(p, all, settings) {
        const mount = $('dynamicContent');
        if (!mount || !window.HomeSections) return;
        const others = all.filter(x => x._id !== p._id);
        // Neeche ke products: pehle isi product se milte-julte
        const related = window.SmartEngine ? SmartEngine.similarTo(p, others, others.length) : others;
        mount.innerHTML =
            HomeSections.blackFriday(others.length ? others : all, settings) +
            HomeSections.deals(all) +
            HomeSections.moreProducts(related, 'More to explore');
    }

    /* ---------------- misc actions (HTML onclick) ---------------- */
    window.toggleLike = function (el) {
        el.classList.toggle('liked');
        const svg = el.querySelector('svg');
        const on = el.classList.contains('liked');
        svg.style.fill = on ? '#e53935' : 'none';
        svg.style.stroke = on ? '#e53935' : '#333';
    };
    window.shareProduct = function () {
        const p = window.currentProductObj;
        if (navigator.share) {
            navigator.share({ title: p ? p.name : document.title, url: window.location.href }).catch(() => {});
        } else if (navigator.clipboard) {
            navigator.clipboard.writeText(window.location.href);
            alert('Link copied to clipboard!');
        }
    };

    /* ---------------- boot ---------------- */
    async function boot() {
        initHeader();
        let all = [], settings = {};
        try {
            const [pr, sr] = await Promise.all([
                fetch('/api/products?limit=200'),
                fetch('/api/settings').catch(() => null)
            ]);
            all = await pr.json();
            settings = (sr && sr.ok) ? await sr.json() : {};
        } catch (e) {
            console.error('Error fetching product:', e);
            return;
        }
        if (!Array.isArray(all)) all = [];
        const p = all.find(x => x._id === id);
        if (!p) { alert('Product not found in database!'); window.location.href = 'index.html'; return; }

        window.currentProductObj = p;
        window.allProducts = all;                       // india-auto.js / cards ke liye
        if (window.SmartEngine) SmartEngine.track('view', p);   // behaviour yaad rakho
        try { currentProductData = p; allProductsData = all; } catch (e) { /* purane scripts ke globals */ }

        populate(p);
        moreInfo(p);
        reviewsBlock(p);
        if (window.ProductAmazon) ProductAmazon.render($('amazon-extras'), p, all);

        if (typeof window.renderProductVariations === 'function') window.renderProductVariations(p, all);
        if (typeof window.renderDiscoverSection === 'function') window.renderDiscoverSection(p, all);

        renderHome(p, all, settings);
        tintHeader(p.imageUrl);
    }

    boot();
})();
