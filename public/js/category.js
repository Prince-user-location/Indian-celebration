(function () {
    'use strict';

    const state = { products: [], currentTab: 'for-you', loaded: false };
    const $ = (id) => document.getElementById(id);
    const sidebarItems = () => document.querySelectorAll('.sidebar-item');

    const CART_KEYS = ['cart', 'cartItems', 'premifysCart'];
    const FALLBACK_IMG = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='150' height='150'><rect width='100%' height='100%' fill='%23f1f2f4'/></svg>";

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
                    ? cart.reduce((t, i) => t + (Number(i.quantity) || 1), 0)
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

    /* ---------- TABS ---------- */
    function switchTab(tabId) {
        state.currentTab = tabId;
        sidebarItems().forEach(el => {
            const on = el.dataset.tab === tabId;
            el.classList.toggle('active', on);
            if (on) el.scrollIntoView({ block: 'nearest' });
        });

        if (tabId === 'for-you') { showSection('for-you'); return; }

        showSection('dynamic');
        $('dynamicTitle').textContent = tabId.replace(/_/g, ' ').toUpperCase();
        const grid = $('dynamicGrid');
        if (!state.loaded) { grid.innerHTML = '<p class="empty-state">Loading...</p>'; return; }
        fillGrid(grid, state.products.filter(p => p.category === tabId), 'No products found in this category.');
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
        switchTab(state.currentTab);
    }

    function liveSearch(query) {
        const q = query.trim().toLowerCase();
        if (!q) { switchTab(state.currentTab); return; }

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

    /* ---------- INIT ---------- */
    async function init() {
        bindEvents();
        updateCartBadge();
        try {
            const [prodRes, setRes] = await Promise.all([fetch('/api/products'), fetch('/api/settings')]);
            state.products = await prodRes.json();
            const settings = await setRes.json();
            document.querySelectorAll('.cat-icon').forEach(img => {
                const url = settings[img.dataset.key];
                if (url) img.src = url;
            });
        } catch (err) {
            console.error('Error fetching data', err);
        }
        state.loaded = true;
        renderNewLaunches();
        switchTab(state.currentTab);
    }

    init();
})();
