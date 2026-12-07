/* ==========================================================
   SEARCH (search bar + mic + scanner)  -  public/js/search.js

   renderSearchBar('container-id')  -> Amazon jaisa search bar banata hai
   Bar par tap            -> search screen (recent, popular, suggestions, results)
   Mic icon               -> voice search (Web Speech API, English / Hindi)
   Scanner icon           -> camera se barcode / QR scan (BarcodeDetector)
   Ranking                -> SmartEngine.rankSearch (typo, intent, discount, stock, pasand)

   Scanner kya karta hai:
     QR me product link (?id=...) ya product id  -> seedha product page
     Barcode jo product ke `barcode` field se match kare -> seedha product page
     Baaki -> us code ko search me daal deta hai
   ========================================================== */
(function () {
    'use strict';
    if (window.SearchUI) return;

    const RECENT_KEY = 'se_recent_searches';
    const LANG_KEY = 'se_voice_lang';

    /* ---------------- helpers ---------------- */
    const esc = s => String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const rupee = n => Number(n || 0).toLocaleString('en-IN');
    const discountOf = p => { const o = p.oldPrice || p.price; return Math.max(0, Math.round(((o - p.price) / o) * 100) || 0); };
    const inStock = p => p.stock == null || Number(p.stock) > 0;
    const pretty = s => String(s || '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

    const SVG = (inner, cls) => `<svg class="${cls || 'se-ic'}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
    const ICON = {
        search: SVG('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>', 'se-ic se-ic-search'),
        mic: SVG('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>'),
        scan: SVG('<path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/><path d="M7 12h10"/>'),
        back: SVG('<path d="M19 12H5M12 5l-7 7 7 7"/>'),
        close: SVG('<path d="M6 6l12 12M18 6L6 18"/>'),
        clock: SVG('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
        trend: SVG('<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>'),
        arrowUpLeft: SVG('<path d="M7 17L17 7M7 7h10v10"/>')
    };

    /* ---------------- products ---------------- */
    let products = null, loadingP = null;
    function loadProducts() {
        if (products) return Promise.resolve(products);
        if (!loadingP) {
            loadingP = fetch('/api/products?limit=500').then(r => r.json())
                .then(a => { products = Array.isArray(a) ? a : []; return products; })
                .catch(() => { loadingP = null; return []; });      // fail hua to dobara try ho sakta hai
        }
        return loadingP;
    }

    /* ---------------- recent searches ---------------- */
    function getRecent() { try { const a = JSON.parse(localStorage.getItem(RECENT_KEY)); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
    function setRecent(list) { try { localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 8))); } catch (e) { /* ignore */ } }
    function addRecent(q) {
        q = String(q || '').trim();
        if (!q) return;
        setRecent([q].concat(getRecent().filter(x => x.toLowerCase() !== q.toLowerCase())));
    }

    /* ---------------- ranking / sorting ---------------- */
    function rank(q, list) {
        if (window.SmartEngine && typeof SmartEngine.rankSearch === 'function') {
            try { return SmartEngine.rankSearch(q, list); } catch (e) { /* fallback neeche */ }
        }
        const toks = String(q).toLowerCase().split(/\s+/).filter(Boolean);
        return list.filter(p => {
            const hay = (p.name + ' ' + (p.category || '') + ' ' + (p.description || '')).toLowerCase();
            return toks.every(t => hay.includes(t));
        });
    }

    function sortResults(list, mode, stockOnly) {
        let a = list.slice();
        if (stockOnly) a = a.filter(inStock);
        if (mode === 'price_asc') a.sort((x, y) => x.price - y.price);
        else if (mode === 'price_desc') a.sort((x, y) => y.price - x.price);
        else if (mode === 'discount') a.sort((x, y) => discountOf(y) - discountOf(x));
        return a;                                   // 'rel' = ranking jaisa hi
    }

    /* ---------------- scanned code -> kya karna hai ---------------- */
    function parseCode(raw, list) {
        const code = String(raw || '').trim();
        if (!code) return { type: 'none' };
        const hasList = Array.isArray(list) && list.length > 0;
        const known = id => !hasList || list.some(p => p._id === id);
        try {
            const u = new URL(code, 'http://x.local');
            const id = u.searchParams.get('id');
            if (id && /^[a-f0-9]{24}$/i.test(id) && known(id)) return { type: 'product', id };
        } catch (e) { /* URL nahi hai */ }
        if (/^[a-f0-9]{24}$/i.test(code) && known(code)) return { type: 'product', id: code };
        const m = (list || []).find(p => [p.barcode, p.sku, p.ean].some(v => v && String(v).trim() === code));
        if (m) return { type: 'product', id: m._id };
        return { type: 'query', q: code };
    }

    /* ---------------- DOM: overlay ---------------- */
    let overlay, input, body, clearBtn, toastEl;
    let state = { q: '', sort: 'rel', stockOnly: false, results: [], open: false };
    let debounceT;

    function ensureOverlay() {
        if (overlay) return;
        overlay = document.createElement('div');
        overlay.className = 'se-overlay';
        overlay.id = 'se-overlay';
        overlay.hidden = true;
        overlay.innerHTML = `
            <div class="se-top">
                <button class="se-icbtn" id="se-back" type="button" aria-label="Back">${ICON.back}</button>
                <div class="se-inputbox">
                    ${ICON.search}
                    <input id="se-q" type="search" inputmode="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Search for Products...">
                    <button class="se-icbtn se-sm" id="se-clear" type="button" aria-label="Clear" hidden>${ICON.close}</button>
                    <button class="se-icbtn se-sm" id="se-mic" type="button" aria-label="Voice search">${ICON.mic}</button>
                    <button class="se-icbtn se-sm" id="se-scan" type="button" aria-label="Scan barcode">${ICON.scan}</button>
                </div>
            </div>
            <div class="se-body" id="se-body"></div>
            <div class="se-toast" id="se-toast"></div>`;
        document.body.appendChild(overlay);
        input = overlay.querySelector('#se-q');
        body = overlay.querySelector('#se-body');
        clearBtn = overlay.querySelector('#se-clear');
        toastEl = overlay.querySelector('#se-toast');

        overlay.querySelector('#se-back').onclick = () => { if (history.state && history.state.seOpen) history.back(); else closeSearch(); };
        overlay.querySelector('#se-mic').onclick = startVoice;
        overlay.querySelector('#se-scan').onclick = openScanner;
        clearBtn.onclick = () => { input.value = ''; clearBtn.hidden = true; input.focus(); renderHome(); };

        input.addEventListener('input', () => {
            clearBtn.hidden = !input.value;
            clearTimeout(debounceT);
            debounceT = setTimeout(() => {
                const v = input.value.trim();
                if (!v) renderHome(); else renderSuggest(v);
            }, 120);
        });
        input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit(input.value); input.blur(); } });

        body.addEventListener('click', onBodyClick);
        document.addEventListener('keydown', e => { if (e.key === 'Escape' && state.open) closeSearch(); });
        window.addEventListener('popstate', () => { if (state.open) closeSearch(true); });
    }

    function toast(msg) {
        ensureOverlay();
        toastEl.textContent = msg;
        toastEl.classList.add('show');
        clearTimeout(toast._t);
        toast._t = setTimeout(() => toastEl.classList.remove('show'), 3200);
    }

    function openSearch(opts) {
        opts = opts || {};
        ensureOverlay();
        if (!state.open) {
            state.open = true;
            overlay.hidden = false;
            document.documentElement.classList.add('se-lock');
            try { history.pushState({ seOpen: 1 }, ''); } catch (e) { /* ignore */ }
        }
        loadProducts().then(() => { if (!input.value.trim() && !state.results.length) renderHome(); });
        if (!input.value.trim()) renderHome();
        if (opts.focus !== false) setTimeout(() => input.focus(), 30);
    }

    function closeSearch(fromPop) {
        if (!state.open) return;
        state.open = false;
        stopVoice(); stopScanner();
        overlay.hidden = true;
        document.documentElement.classList.remove('se-lock');
        if (!fromPop && history.state && history.state.seOpen) { try { history.back(); } catch (e) { /* ignore */ } }
    }

    /* ---------------- views ---------------- */
    function popular() {
        const list = products || [];
        const byViews = list.filter(p => p.views > 0).sort((a, b) => b.views - a.views).slice(0, 6).map(p => String(p.name).slice(0, 30));
        if (byViews.length >= 3) return byViews;
        const cats = Array.from(new Set(list.map(p => p.category).filter(Boolean))).slice(0, 6).map(pretty);
        return cats;
    }

    function renderHome() {
        state.results = [];
        const recent = getRecent();
        const pop = popular();
        let h = '';
        if (recent.length) {
            h += `<div class="se-sec"><div class="se-sec-head"><h3>Recent searches</h3><button class="se-link" data-act="clear-recent" type="button">Clear</button></div>
                ${recent.map(q => `<div class="se-row" data-q="${esc(q)}">${ICON.clock}<span class="se-row-text">${esc(q)}</span><button class="se-icbtn se-sm" data-act="fill" data-q="${esc(q)}" aria-label="Edit">${ICON.arrowUpLeft}</button></div>`).join('')}</div>`;
        }
        if (pop.length) {
            h += `<div class="se-sec"><h3>${(products || []).some(p => p.views > 0) ? 'Trending' : 'Browse'}</h3>
                <div class="se-chips">${pop.map(q => `<button class="se-chip" data-q="${esc(q)}" type="button">${ICON.trend}${esc(q)}</button>`).join('')}</div></div>`;
        }
        if (!h) h = '<div class="se-empty">Kuch bhi search karo: product, brand ya category.</div>';
        body.innerHTML = h;
    }

    function renderSuggest(q) {
        const list = products || [];
        if (!list.length) { body.innerHTML = '<div class="se-empty">Loading...</div>'; loadProducts().then(() => { if (input.value.trim() === q) renderSuggest(q); }); return; }
        const top = rank(q, list).slice(0, 6);
        const recent = getRecent().filter(r => r.toLowerCase().startsWith(q.toLowerCase()) && r.toLowerCase() !== q.toLowerCase()).slice(0, 2);
        let h = `<div class="se-row se-row-go" data-q="${esc(q)}">${ICON.search}<span class="se-row-text">Search for <b>${esc(q)}</b></span></div>`;
        h += recent.map(r => `<div class="se-row" data-q="${esc(r)}">${ICON.clock}<span class="se-row-text">${esc(r)}</span></div>`).join('');
        h += top.map(p => `
            <a class="se-sug" href="/product.html?id=${esc(p._id)}" data-name="${esc(p.name)}">
                <span class="se-sug-img"><img src="${esc(p.imageUrl)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'"></span>
                <span class="se-sug-info"><span class="se-sug-name">${esc(p.name)}</span><span class="se-sug-meta">${esc(pretty(p.category))} · ₹${rupee(p.price)}</span></span>
            </a>`).join('');
        if (!top.length) h += '<div class="se-empty se-empty-sm">Koi product match nahi hua. Enter dabao ya spelling check karo.</div>';
        body.innerHTML = h;
    }

    function cardHtml(p) {
        const off = discountOf(p);
        return `
            <a class="se-card" href="/product.html?id=${esc(p._id)}" data-name="${esc(p.name)}">
                <div class="se-card-img"><img src="${esc(p.imageUrl)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'"></div>
                <div class="se-card-name">${esc(p.name)}</div>
                <div class="se-card-price">${off > 0 ? `<span class="se-off">-${off}%</span>` : ''}<span class="se-price"><sup>₹</sup>${rupee(p.price)}</span></div>
                ${off > 0 ? `<div class="se-mrp">M.R.P.: <s>₹${rupee(p.oldPrice)}</s></div>` : ''}
                ${inStock(p) ? '' : '<div class="se-oos">Currently unavailable</div>'}
            </a>`;
    }

    function renderResults(note) {
        const list = sortResults(state.results, state.sort, state.stockOnly);
        const chip = (id, label) => `<button class="se-chip se-chip-sort${state.sort === id ? ' active' : ''}" data-sort="${id}" type="button">${label}</button>`;
        let h = `<div class="se-res-head"><h2 class="se-res-title">${list.length} result${list.length === 1 ? '' : 's'} <span>for “${esc(state.q)}”</span></h2></div>
            <div class="se-chips se-chips-row">
                ${chip('rel', 'Best match')}${chip('price_asc', 'Price: Low to High')}${chip('price_desc', 'Price: High to Low')}${chip('discount', 'Discount')}
                <button class="se-chip se-chip-sort${state.stockOnly ? ' active' : ''}" data-act="stock" type="button">In stock</button>
            </div>`;
        if (note) h += `<div class="se-note">${esc(note)}</div>`;
        if (!list.length) {
            const pop = popular();
            h += `<div class="se-empty">“${esc(state.q)}” ke liye kuch nahi mila.<br><small>Spelling check karo ya chhota shabd try karo.</small></div>`;
            if (pop.length) h += `<div class="se-chips">${pop.map(q => `<button class="se-chip" data-q="${esc(q)}" type="button">${ICON.trend}${esc(q)}</button>`).join('')}</div>`;
        } else {
            h += `<div class="se-grid">${list.map(cardHtml).join('')}</div>`;
        }
        body.innerHTML = h;
        body.scrollTop = 0;
    }

    /* ---------------- search ---------------- */
    function submit(q, note) {
        q = String(q || '').trim();
        if (!q) { renderHome(); return; }
        ensureOverlay();
        if (!state.open) openSearch({ focus: false });
        input.value = q; clearBtn.hidden = false;
        state.q = q; state.sort = 'rel'; state.stockOnly = false;
        addRecent(q);
        if (window.SmartEngine && SmartEngine.track) { try { SmartEngine.track('search', null, q); } catch (e) { /* ignore */ } }
        body.innerHTML = '<div class="se-empty">Searching...</div>';
        loadProducts().then(list => { state.results = rank(q, list); renderResults(note); });
    }

    function onBodyClick(e) {
        const act = e.target.closest('[data-act]');
        if (act) {
            const a = act.dataset.act;
            if (a === 'clear-recent') { setRecent([]); renderHome(); }
            else if (a === 'fill') { e.stopPropagation(); input.value = act.dataset.q; clearBtn.hidden = false; input.focus(); renderSuggest(act.dataset.q); }
            else if (a === 'stock') { state.stockOnly = !state.stockOnly; renderResults(); }
            return;
        }
        const sortBtn = e.target.closest('[data-sort]');
        if (sortBtn) { state.sort = sortBtn.dataset.sort; renderResults(); return; }
        const link = e.target.closest('a[data-name]');
        if (link) { addRecent(state.q || link.dataset.name); return; }          // product page khulne do
        const q = e.target.closest('[data-q]');
        if (q) submit(q.dataset.q);
    }

    /* ---------------- VOICE ---------------- */
    let rec = null, voiceSheet = null, voiceText = '', voiceFinal = false;

    function getLang() { try { return localStorage.getItem(LANG_KEY) || 'en-IN'; } catch (e) { return 'en-IN'; } }
    function setLang(l) { try { localStorage.setItem(LANG_KEY, l); } catch (e) { /* ignore */ } }

    function ensureVoiceSheet() {
        if (voiceSheet) return;
        voiceSheet = document.createElement('div');
        voiceSheet.className = 'se-sheet';
        voiceSheet.hidden = true;
        voiceSheet.innerHTML = `
            <div class="se-sheet-card">
                <div class="se-voice-title" id="se-voice-title">Listening...</div>
                <button class="se-voice-mic" id="se-voice-orb" type="button" aria-label="Dobara bolo">${ICON.mic}</button>
                <div class="se-voice-text" id="se-voice-text">Bolo: “sasta sneakers” ya “diwali decoration”</div>
                <div class="se-voice-lang">
                    <button type="button" data-lang="en-IN">English</button>
                    <button type="button" data-lang="hi-IN">हिन्दी</button>
                </div>
                <button class="se-sheet-cancel" id="se-voice-cancel" type="button">Cancel</button>
            </div>`;
        overlay.appendChild(voiceSheet);
        voiceSheet.querySelector('#se-voice-cancel').onclick = stopVoice;
        voiceSheet.querySelector('#se-voice-orb').onclick = () => { if (!rec) startVoice(); };
        voiceSheet.querySelectorAll('[data-lang]').forEach(b => {
            b.onclick = () => { setLang(b.dataset.lang); paintLang(); stopVoice(); startVoice(); };
        });
    }
    function paintLang() {
        const l = getLang();
        voiceSheet.querySelectorAll('[data-lang]').forEach(b => b.classList.toggle('active', b.dataset.lang === l));
    }

    function startVoice() {
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        openSearch({ focus: false });
        ensureVoiceSheet();
        if (!SR) { toast('Is browser me voice search nahi chalta. Chrome use karo.'); return; }
        if (rec) return;
        voiceText = '';
        voiceSheet.hidden = false; paintLang();
        voiceSheet.querySelector('#se-voice-title').textContent = 'Listening...';
        voiceSheet.querySelector('#se-voice-text').textContent = 'Ab bolo...';
        voiceSheet.classList.add('listening');

        const my = new SR();
        rec = my;
        my.lang = getLang();
        my.interimResults = true;
        my.continuous = false;
        my.maxAlternatives = 1;
        // Har handler me check: purana (abort hua) recognition naye ko disturb na kare
        my.onresult = e => {
            if (rec !== my) return;
            let t = '';
            for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript;
            voiceText = t.trim();
            voiceSheet.querySelector('#se-voice-text').textContent = voiceText || '...';
            input.value = voiceText; clearBtn.hidden = !voiceText;
        };
        my.onerror = e => {
            if (rec !== my) return;
            const msg = {
                'not-allowed': 'Mic ki permission do (browser settings me).',
                'service-not-allowed': 'Mic ki permission do (browser settings me).',
                'no-speech': 'Kuch sunai nahi diya. Dobara bolo.',
                'audio-capture': 'Mic nahi mila.',
                'network': 'Internet check karo, voice search ko net chahiye.',
                'language-not-supported': 'Ye bhasha is phone par support nahi hai.'
            }[e.error];
            if (e.error !== 'aborted') toast(msg || 'Voice search me dikkat aayi. Dobara try karo.');
            voiceText = '';
        };
        my.onend = () => {
            if (rec !== my) return;
            rec = null;
            voiceSheet.classList.remove('listening');
            voiceSheet.hidden = true;
            if (voiceText) submit(voiceText);
        };
        try { my.start(); } catch (e) { rec = null; voiceSheet.hidden = true; toast('Mic shuru nahi ho paya.'); }
    }

    function stopVoice() {
        const r = rec;
        rec = null;                       // pehle null: purane onend ko ignore karne ke liye
        voiceText = '';
        if (r) { try { r.abort(); } catch (e) { /* ignore */ } }
        if (voiceSheet) { voiceSheet.classList.remove('listening'); voiceSheet.hidden = true; }
    }

    /* ---------------- SCANNER ---------------- */
    let scanSheet = null, stream = null, scanRAF = 0, detector = null, scanning = false;
    const WANTED = ['qr_code', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'];

    function ensureScanSheet() {
        if (scanSheet) return;
        scanSheet = document.createElement('div');
        scanSheet.className = 'se-scan';
        scanSheet.hidden = true;
        scanSheet.innerHTML = `
            <video id="se-video" playsinline muted autoplay></video>
            <div class="se-scan-top"><button class="se-icbtn se-light" id="se-scan-close" type="button" aria-label="Close">${ICON.close}</button><span>Barcode ya QR scan karo</span></div>
            <div class="se-scan-frame"><i></i><i></i><i></i><i></i></div>
            <div class="se-scan-hint" id="se-scan-hint">Code ko frame ke andar rakho</div>
            <label class="se-scan-photo" id="se-scan-photo-wrap" hidden>Photo se scan karo<input id="se-scan-file" type="file" accept="image/*" capture="environment"></label>`;
        overlay.appendChild(scanSheet);
        scanSheet.querySelector('#se-scan-close').onclick = stopScanner;
        scanSheet.querySelector('#se-scan-file').onchange = async e => {
            const f = e.target.files && e.target.files[0];
            e.target.value = '';
            if (!f || !detector) return;
            try {
                const bmp = await createImageBitmap(f);
                const codes = await detector.detect(bmp);
                if (codes.length) onCode(codes[0].rawValue); else hint('Photo me code nahi mila. Saaf photo lo.');
            } catch (err) { hint('Photo padh nahi paya.'); }
        };
    }
    const hint = t => { if (scanSheet) scanSheet.querySelector('#se-scan-hint').textContent = t; };

    async function openScanner() {
        openSearch({ focus: false });
        ensureScanSheet();
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            toast('Camera nahi chal sakta (HTTPS ya localhost chahiye).'); return;
        }
        if (!('BarcodeDetector' in window)) {
            toast('Is browser me scanner support nahi hai. Android Chrome use karo.'); return;
        }
        try {
            let formats = WANTED;
            if (BarcodeDetector.getSupportedFormats) {
                const sup = await BarcodeDetector.getSupportedFormats();
                formats = WANTED.filter(f => sup.includes(f));
                if (!formats.length) formats = sup;
            }
            detector = new BarcodeDetector({ formats });
        } catch (e) { toast('Scanner shuru nahi ho paya.'); return; }

        scanSheet.hidden = false;
        scanSheet.querySelector('#se-scan-photo-wrap').hidden = false;
        hint('Camera khul raha hai...');
        try {
            stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        } catch (e) {
            scanSheet.hidden = true;
            toast(e && e.name === 'NotAllowedError' ? 'Camera ki permission do (browser settings me).' : 'Camera nahi khul paya.');
            return;
        }
        const v = scanSheet.querySelector('#se-video');
        v.srcObject = stream;
        try { await v.play(); } catch (e) { /* autoplay */ }
        hint('Code ko frame ke andar rakho');
        scanning = true;
        let last = 0;
        const tick = ts => {
            if (!scanning) return;
            if (ts - last > 200 && v.readyState >= 2) {
                last = ts;
                detector.detect(v).then(codes => { if (scanning && codes.length) onCode(codes[0].rawValue); }).catch(() => {});
            }
            scanRAF = requestAnimationFrame(tick);
        };
        scanRAF = requestAnimationFrame(tick);
    }

    function stopScanner() {
        scanning = false;
        if (scanRAF) cancelAnimationFrame(scanRAF);
        if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
        if (scanSheet) { scanSheet.hidden = true; const v = scanSheet.querySelector('#se-video'); if (v) v.srcObject = null; }
    }

    async function onCode(raw) {
        if (!scanning && !stream && scanSheet && scanSheet.hidden) return;
        if (navigator.vibrate) { try { navigator.vibrate(60); } catch (e) { /* ignore */ } }
        stopScanner();
        const list = await loadProducts();
        const r = parseCode(raw, list);
        if (r.type === 'product') { window.location.href = '/product.html?id=' + r.id; return; }
        if (r.type === 'query') submit(r.q, `Scan hua code: ${r.q}. Is code ka koi product nahi mila, isliye search kiya gaya.`);
    }

    /* ---------------- search bar (har page par) ---------------- */
    window.renderSearchBar = function (containerId) {
        const c = document.getElementById(containerId || 'search-bar-container');
        if (!c) return;
        c.innerHTML = `
            <div class="amazon-search-wrapper">
                <div class="amazon-search-box se-bar" role="search">
                    ${ICON.search}
                    <span class="se-ph" data-se="open">Search for Products...</span>
                    <button class="se-icbtn" data-se="mic" type="button" aria-label="Voice search">${ICON.mic}</button>
                    <button class="se-icbtn" data-se="scan" type="button" aria-label="Scan barcode">${ICON.scan}</button>
                </div>
            </div>`;
        const box = c.querySelector('.se-bar');
        box.addEventListener('click', e => {
            const t = e.target.closest('[data-se]');
            const what = t ? t.dataset.se : 'open';
            if (what === 'mic') startVoice();
            else if (what === 'scan') openScanner();
            else openSearch();
        });
        loadProducts();     // peeche se data tayyar rakho
    };

    window.SearchUI = {
        open: openSearch, close: closeSearch, search: q => submit(q), startVoice, openScanner,
        _test: { parseCode, sortResults, discountOf }
    };
})();
