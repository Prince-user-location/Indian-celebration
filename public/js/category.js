(function () {
    'use strict';

    const state = { products: [], currentTab: 'for-you', subTab: 'all', loaded: false };

    const SUBCATS = {
        minutes: [
            { id: 'staples_grains',   hi: 'अनाज और दालें',              en: 'Staples & Grains' },
            { id: 'oils_ghee_spices', hi: 'तेल, घी और मसाले',           en: 'Oils, Ghee & Spices' },
            { id: 'dairy_bakery',     hi: 'डेयरी और बेकरी',              en: 'Dairy & Bakery' },
            { id: 'fruits_veg',       hi: 'फल और सब्जियां',              en: 'Fruits & Vegetables' },
            { id: 'snacks_packaged',  hi: 'स्नैक्स और पैकेट वाला खाना',  en: 'Snacks & Packaged Food' },
            { id: 'beverages',        hi: 'पीने की चीजें',               en: 'Beverages' },
            { id: 'dry_fruits',       hi: 'ड्राई फ्रूट्स',               en: 'Dry Fruits' },
            { id: 'household_care',   hi: 'घर और शरीर की सफाई का सामान', en: 'Household & Personal Care' }
        ]
    };

    const CART_KEYS = ['cart', 'cartItems', 'premifysCart'];
    const FALLBACK_IMG = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='150' height='150'><rect width='100%' height='100%' fill='%23f1f2f4'/></svg>";

    const $ = (id) => document.getElementById(id);
    const sidebarItems = () => document.querySelectorAll('.sidebar-item');

    function escapeHtml(str) {
        if (!str) return '';
        return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
    }

    /* ---------- CART BADGE ---------- */
    function updateCartBadge() {
        const badge = $('headerCartBadge');
        let total = 0;
        for (const k of CART_KEYS) {
            const raw = localStorage.getItem(k);
            if (!raw) continue;
            try {
                const cart = JSON.parse(raw);
                total = Array.isArray(cart)
                    ? cart.reduce((t, i) => t + (Number(i.quantity || i.qty) || 1), 0)
                    : Object.values(cart || {}).reduce((t, q) => t + (Number(q) || 0), 0);
            } catch (e) { total = 0; }
            break;
        }
        badge.style.display = total > 0 ? 'flex' : 'none';
        if (total > 0) badge.textContent = total > 99 ? '99+' : total;
    }

    /* ---------- RENDER ---------- */
    function cardHtml(p) {
        return `<div class="product-card" data-id="${escapeHtml(p._id)}">
            <div class="img-box"><img src="${escapeHtml(p.imageUrl)}" alt="" loading="lazy"></div>
            <div class="product-name">${escapeHtml(p.name)}</div>
        </div>`;
    }

    function fillGrid(grid, list, emptyMsg) {
        grid.innerHTML = list.length
            ? list.map(cardHtml).join('')
            : `<p class="empty-state">${emptyMsg}</p>`;
    }

    function renderNewLaunches() {
        fillGrid($('newLaunchesGrid'), state.products.slice(0, 6), 'No new launches.');
    }

    function showSection(name) {
        ['for-you', 'dynamic', 'search'].forEach(n => { $('tab-' + n).hidden = (n !== name); });
        $('mainContent').scrollTop = 0;
    }

    /* ---------- SUB CATEGORY CHIPS ---------- */
    function renderChips() {
        const box = $('subChips');
        const list = SUBCATS[state.currentTab];
        if (!list) { box.hidden = true; box.innerHTML = ''; return; }
        const all = [{ id: 'all', hi: 'सभी', en: 'All' }].concat(list);
        box.innerHTML = all.map(c =>
            `<button type="button" class="sub-chip${c.id === state.subTab ? ' active' : ''}" data-sub="${c.id}">${escapeHtml(c.hi)}<small>${escapeHtml(c.en)}</small></button>`
        ).join('');
        box.hidden = false;
        const act = box.querySelector('.active');
        if (act) act.scrollIntoView({ inline: 'center', block: 'nearest' });
    }

    /* ---------- TABS ---------- */
    function renderCurrent() {
        const tabId = state.currentTab;
        if (tabId === 'for-you') { showSection('for-you'); return; }

        showSection('dynamic');
        $('dynamicTitle').textContent = tabId.replace(/_/g, ' ').toUpperCase();
        renderChips();

        const grid = $('dynamicGrid');
        if (!state.loaded) { grid.innerHTML = '<p class="empty-state">Loading...</p>'; return; }

        let list = state.products.filter(p => p.category === tabId);
        if (SUBCATS[tabId] && state.subTab !== 'all') {
            list = list.filter(p => p.subCategory === state.subTab);
        }
        fillGrid(grid, list, 'No products found in this category.');
    }

    function switchTab(tabId) {
        state.currentTab = tabId;
        state.subTab = 'all';
        sidebarItems().forEach(el => {
            const on = el.dataset.tab === tabId;
            el.classList.toggle('active', on);
            if (on) el.scrollIntoView({ block: 'nearest' });
        });
        renderCurrent();
    }

    /* ---------- SEARCH ---------- */
    function openSearch() {
        $('searchOverlay').classList.add('open');
        setTimeout(() => $('searchInput').focus(), 200);
    }

    function closeSearch() {
        $('searchOverlay').classList.remove('open');
        $('searchInput').value = '';
        $('searchInput').blur();
        renderCurrent();
    }

    function liveSearch(query) {
        const q = query.trim().toLowerCase();
        if (!q) { renderCurrent(); return; }

        showSection('search');
        const results = state.products.filter(p =>
            (p.name || '').toLowerCase().includes(q) ||
            (p.category || '').toLowerCase().replace(/_/g, ' ').includes(q));
        $('searchTitle').textContent = `Results for "${query.trim()}" (${results.length})`;
        fillGrid($('searchGrid'), results, 'No products found.');
    }

    /* ---------- EVENTS ---------- */
    function bindEvents() {
        $('backBtn').addEventListener('click', () => { location.href = 'index.html'; });
        $('cartBtn').addEventListener('click', () => { location.href = 'cart.html'; });
        $('searchBtn').addEventListener('click', openSearch);
        $('searchBack').addEventListener('click', closeSearch);
        $('searchClose').addEventListener('click', closeSearch);
        $('searchInput').addEventListener('input', (e) => liveSearch(e.target.value));

        $('sidebar').addEventListener('click', (e) => {
            const item = e.target.closest('.sidebar-item');
            if (item) switchTab(item.dataset.tab);
        });

        $('subChips').addEventListener('click', (e) => {
            const chip = e.target.closest('.sub-chip');
            if (!chip) return;
            state.subTab = chip.dataset.sub;
            renderCurrent();
            $('mainContent').scrollTop = 0;
        });

        $('mainContent').addEventListener('click', (e) => {
            const card = e.target.closest('.product-card');
            if (card) { location.href = 'product.html?id=' + encodeURIComponent(card.dataset.id); return; }

            const go = e.target.closest('[data-goto]');
            if (go) { switchTab(go.dataset.goto); return; }

            const link = e.target.closest('[data-href]');
            if (link) { location.href = link.dataset.href; return; }

            const msg = e.target.closest('[data-alert]');
            if (msg) alert(msg.dataset.alert);
        });

        document.addEventListener('error', (e) => {
            const img = e.target;
            if (img.tagName !== 'IMG') return;
            if (img.id === 'bannerImg') { img.style.display = 'none'; return; }
            if (img.src !== FALLBACK_IMG) img.src = FALLBACK_IMG;
        }, true);

        window.addEventListener('storage', (e) => {
            if (CART_KEYS.includes(e.key)) updateCartBadge();
        });
        window.addEventListener('pageshow', updateCartBadge);
    }

    /* ---------- ADMIN SETTINGS (icons + banner) ---------- */
    function applySettings(settings) {
        document.querySelectorAll('.cat-icon').forEach(img => {
            const url = settings[img.dataset.key];
            if (url) img.src = url;
        });

        const bImg = $('bannerImg');
        if (settings.categoryBannerImg) {
            bImg.style.display = '';
            bImg.src = settings.categoryBannerImg;
        }
        if (settings.categoryBannerTitle) {
            document.querySelector('.banner-title').textContent = settings.categoryBannerTitle;
        }
        if (settings.categoryBannerTarget) {
            document.querySelector('.banner-btn').dataset.goto = settings.categoryBannerTarget;
        }
    }

    /* ---------- INIT ---------- */
    async function init() {
        bindEvents();
        updateCartBadge();
        try {
            const [prodRes, setRes] = await Promise.all([
                fetch('/api/products?limit=1000'),
                fetch('/api/settings')
            ]);
            state.products = await prodRes.json();
            applySettings(await setRes.json());
        } catch (err) {
            console.error('Error fetching data', err);
        }
        state.loaded = true;
        renderNewLaunches();
        renderCurrent();
    }

    init();
})();
