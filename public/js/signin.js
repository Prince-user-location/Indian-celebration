/* ==========================================================
   SIGN IN PAGE: login, register, email OTP, phone OTP, forgot/reset password
   Sab kuch /api/auth/* (gateway) se hota hai. Password ya OTP kahin save nahi hota.

   Session localStorage 'ps_session' me rehta hai (access + refresh token).
   mirrorOldLogin = true ho to 'currentUser' (naam, email, phone) bhi likha jata hai,
   taaki profile.html jaise purane pages naye login ko pehchanein.
   ========================================================== */
(function () {
    'use strict';

    const CFG = Object.assign({
        api: '/api/auth',
        afterLogin: 'profile.html',
        mirrorOldLogin: true,
        sessionKey: 'ps_session',
        oldKey: 'currentUser'
    }, window.SIGNIN_CONFIG || {});

    const card = document.getElementById('siCard');
    const $ = id => document.getElementById(id);
    const state = { email: '', phone: '', phoneSent: false, notice: '' };
    let timers = [];

    /* ---------- helpers ---------- */
    function show(h) {
        timers.forEach(clearInterval); timers = [];
        card.innerHTML = h;
        const f = card.querySelector('input');
        if (f) f.focus();
        if (state.notice) { say(state.notice, 'ok'); state.notice = ''; }
    }
    function say(text, kind) {
        const m = $('siMsg');
        if (!m) return;
        m.className = 'si-msg' + (kind ? ' ' + kind : '');
        m.textContent = text || '';
    }
    function busy(btn, on, label) {
        btn.disabled = on;
        btn.textContent = on ? (label || 'Please wait...') : btn.dataset.label;
    }
    function cooldown(btn, secs) {
        let s = Math.max(1, Number(secs) || 60);
        btn.disabled = true;
        const tick = () => {
            if (s <= 0) { btn.disabled = false; btn.textContent = btn.dataset.label; return; }
            btn.textContent = btn.dataset.label + ' (' + s + 's)';
            s -= 1;
        };
        tick();
        timers.push(setInterval(() => { tick(); }, 1000));
    }
    const digits = v => String(v || '').replace(/\D/g, '');

    async function api(path, opts) {
        const o = opts || {};
        const headers = { Accept: 'application/json' };
        if (o.body) headers['Content-Type'] = 'application/json';
        if (o.token) headers.Authorization = 'Bearer ' + o.token;
        let res, data = null;
        try {
            res = await fetch(CFG.api + path, { method: o.method || 'POST', headers, body: o.body ? JSON.stringify(o.body) : undefined, credentials: 'same-origin' });
        } catch (e) {
            return { ok: false, status: 0, data: { error: { code: 'NETWORK', message: 'Server se connection nahi ho paya. Internet ya server check karo.' } } };
        }
        try { data = await res.json(); } catch (e) { data = null; }
        return { ok: res.ok && !!data && data.ok !== false, status: res.status, data: data || {} };
    }
    function errCode(r) { return (r.data && r.data.error && r.data.error.code) || ''; }
    function errText(r) {
        const e = r.data && r.data.error;
        if (!e) return 'Kuch gadbad ho gayi. Dobara try karo.';
        if (Array.isArray(e.details) && e.details[0] && e.details[0].message) return e.details[0].message;
        return e.message || 'Kuch gadbad ho gayi. Dobara try karo.';
    }
    function retryAfter(r) { const d = r.data && r.data.error && r.data.error.details; return d && d.retryAfterSec; }

    function nextUrl() {
        const n = new URLSearchParams(window.location.search).get('next');
        return (n && /^[a-zA-Z0-9][a-zA-Z0-9_\-./?=&%]*$/.test(n) && n.indexOf('..') === -1) ? n : CFG.afterLogin;
    }

    /* ---------- session ---------- */
    function saveSession(d) {
        const s = { accessToken: d.accessToken, refreshToken: d.refreshToken || null, expiresAt: Date.now() + (Number(d.expiresIn) || 900) * 1000, user: d.user || null };
        try {
            localStorage.setItem(CFG.sessionKey, JSON.stringify(s));
            if (CFG.mirrorOldLogin && d.user) localStorage.setItem(CFG.oldKey, JSON.stringify({ id: d.user.id, name: d.user.name, email: d.user.email, phone: d.user.phone }));
        } catch (e) { /* storage full */ }
    }
    function readSession() { try { return JSON.parse(localStorage.getItem(CFG.sessionKey)); } catch (e) { return null; } }
    function clearSession() {
        try { localStorage.removeItem(CFG.sessionKey); if (CFG.mirrorOldLogin) localStorage.removeItem(CFG.oldKey); } catch (e) { /* ignore */ }
    }

    /* ==========================================================
       VIEWS
       ========================================================== */
    function viewLogin() {
        show(`
            <h1>Sign in</h1>
            <p class="si-sub">Apne PremSagar account me login karo.</p>
            <form id="f" novalidate>
                <label for="email">Email</label>
                <input id="email" type="email" autocomplete="username" inputmode="email" autocapitalize="none" required>
                <label for="pw">Password</label>
                <input id="pw" type="password" autocomplete="current-password" required>
                <div class="si-msg" id="siMsg" role="alert"></div>
                <button class="si-btn" type="submit" data-label="Sign in">Sign in</button>
            </form>
            <div class="si-links"><button class="si-link" type="button" data-go="forgot">Forgot password?</button></div>
            <div class="si-or">Naye ho?</div>
            <button class="si-btn si-btn-line" type="button" data-go="register" data-label="Create your account">Create your account</button>`);
        if (state.email) $('email').value = state.email;
        $('f').onsubmit = async e => {
            e.preventDefault();
            const email = $('email').value.trim().toLowerCase(), pw = $('pw').value;
            if (!email || !pw) return say('Email aur password dono daalo.', 'err');
            const btn = e.target.querySelector('.si-btn'); busy(btn, true, 'Signing in...');
            const r = await api('/login', { body: { email, password: pw } });
            $('pw').value = '';
            busy(btn, false);
            if (r.ok) { saveSession(r.data); return window.location.assign(nextUrl()); }
            if (errCode(r) === 'ACCOUNT_PENDING') {
                state.email = email;
                const d = (r.data.error && r.data.error.details) || {};
                if (d.emailVerified === false) {
                    await api('/send-email-otp', { body: { email } });
                    state.notice = 'Pehle email verify karo. Naya OTP bhej diya.';
                    return viewEmail(60);
                }
                state.phoneSent = false;
                state.notice = 'Ab mobile number verify karna baaki hai.';
                return viewPhone();
            }
            say(errText(r), 'err');
        };
    }

    function viewRegister() {
        show(`
            <h1>Create account</h1>
            <p class="si-sub">Email par ek OTP aayega.</p>
            <form id="f" novalidate>
                <label for="name">Your name</label>
                <input id="name" type="text" autocomplete="name" required>
                <label for="email">Email</label>
                <input id="email" type="email" autocomplete="email" inputmode="email" autocapitalize="none" required>
                <label for="phone">Mobile number</label>
                <div class="si-phone"><span class="si-cc">+91</span><input id="phone" type="tel" inputmode="numeric" maxlength="10" autocomplete="tel-national" required></div>
                <label for="pw">Password</label>
                <input id="pw" type="password" autocomplete="new-password" required>
                <p class="si-hint">Kam se kam 8 akshar, ek letter aur ek number.</p>
                <div class="si-msg" id="siMsg" role="alert"></div>
                <button class="si-btn" type="submit" data-label="Continue">Continue</button>
            </form>
            <div class="si-or">Pehle se account hai?</div>
            <button class="si-btn si-btn-line" type="button" data-go="login" data-label="Sign in">Sign in</button>`);
        $('phone').oninput = e => { e.target.value = digits(e.target.value).slice(0, 10); };
        $('f').onsubmit = async e => {
            e.preventDefault();
            const name = $('name').value.trim(), email = $('email').value.trim().toLowerCase(), phone = digits($('phone').value), pw = $('pw').value;
            if (!name || !email || !phone || !pw) return say('Saari jaankari bharo.', 'err');
            const btn = e.target.querySelector('.si-btn'); busy(btn, true, 'Creating...');
            const r = await api('/register', { body: { name, email, phone, password: pw } });
            $('pw').value = '';
            busy(btn, false);
            if (!r.ok) return say(errText(r), 'err');
            state.email = email; state.phone = phone; state.phoneSent = false;
            state.notice = r.data.emailOtpSent === false ? 'Account ban gaya. OTP bhejne ke liye "Resend OTP" dabao.' : 'Hamne ' + email + ' par OTP bheja hai.';
            viewEmail(r.data.emailOtpSent === false ? 0 : 60);
        };
    }

    function viewEmail(wait) {
        show(`
            <h1>Verify your email</h1>
            <p class="si-sub">6 ank ka OTP <b id="shownEmail"></b> par bheja gaya hai. Spam folder bhi dekh lo.</p>
            <form id="f" novalidate>
                <label for="otp">Email OTP</label>
                <input id="otp" class="si-otp" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" required>
                <div class="si-msg" id="siMsg" role="alert"></div>
                <button class="si-btn" type="submit" data-label="Verify email">Verify email</button>
            </form>
            <button class="si-btn si-btn-line" id="resend" type="button" data-label="Resend OTP">Resend OTP</button>
            <div class="si-links"><button class="si-link" type="button" data-go="login">Back to sign in</button></div>`);
        $('shownEmail').textContent = state.email;
        $('otp').oninput = e => { e.target.value = digits(e.target.value).slice(0, 6); };
        if (wait) cooldown($('resend'), wait);
        $('resend').onclick = async e => {
            const b = e.currentTarget; b.disabled = true;
            const r = await api('/send-email-otp', { body: { email: state.email } });
            if (r.ok) { say('Naya OTP bhej diya.', 'ok'); cooldown(b, 60); }
            else { say(errText(r), 'err'); cooldown(b, retryAfter(r) || 30); }
        };
        $('f').onsubmit = async e => {
            e.preventDefault();
            const otp = digits($('otp').value);
            if (otp.length !== 6) return say('6 ank ka OTP daalo.', 'err');
            const btn = e.target.querySelector('.si-btn'); busy(btn, true, 'Verifying...');
            const r = await api('/verify-email-otp', { body: { email: state.email, otp } });
            busy(btn, false);
            if (!r.ok) return say(errText(r), 'err');
            if (r.data.activated) { state.notice = 'Email verify ho gaya. Ab sign in karo.'; return viewLogin(); }
            state.phoneSent = false;
            state.notice = 'Email verify ho gaya. Ab mobile number verify karo.';
            viewPhone();
        };
    }

    function viewPhone() {
        const sent = state.phoneSent;
        show(`
            <h1>Verify your mobile</h1>
            <p class="si-sub">${sent ? '6 ank ka OTP SMS se aayega.' : 'Mobile number par OTP bheja jayega.'}</p>
            <form id="f" novalidate>
                <label for="phone">Mobile number</label>
                <div class="si-phone"><span class="si-cc">+91</span><input id="phone" type="tel" inputmode="numeric" maxlength="10" autocomplete="tel-national" ${sent ? 'readonly' : ''} required></div>
                ${sent ? `<label for="otp">Mobile OTP</label>
                <input id="otp" class="si-otp" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" required>` : ''}
                <div class="si-msg" id="siMsg" role="alert"></div>
                <button class="si-btn" type="submit" data-label="${sent ? 'Verify mobile' : 'Send OTP'}">${sent ? 'Verify mobile' : 'Send OTP'}</button>
            </form>
            ${sent ? '<button class="si-btn si-btn-line" id="resend" type="button" data-label="Resend OTP">Resend OTP</button>' : ''}
            <div class="si-links"><button class="si-link" type="button" data-go="login">Back to sign in</button></div>`);
        $('phone').value = state.phone;
        $('phone').oninput = e => { e.target.value = digits(e.target.value).slice(0, 10); };
        const send = async btn => {
            const r = await api('/send-phone-otp', { body: { phone: state.phone } });
            if (r.ok) {
                state.phoneSent = true;
                state.notice = r.data.provider === 'mock' ? 'Test mode: SMS nahi jata. OTP server ke log (~/auth.log) me dekho.' : 'OTP bhej diya.';
                viewPhone();
                const rb = $('resend'); if (rb) cooldown(rb, r.data.cooldownSec || 60);
            } else {
                say(errText(r), 'err');
                if (btn) { busy(btn, false); }
            }
        };
        if (sent) {
            $('resend').onclick = async e => {
                const b = e.currentTarget; b.disabled = true;
                const r = await api('/send-phone-otp', { body: { phone: state.phone } });
                if (r.ok) { say('Naya OTP bhej diya.', 'ok'); cooldown(b, r.data.cooldownSec || 60); }
                else { say(errText(r), 'err'); cooldown(b, retryAfter(r) || 30); }
            };
        }
        $('f').onsubmit = async e => {
            e.preventDefault();
            const btn = e.target.querySelector('.si-btn');
            if (!sent) {
                const phone = digits($('phone').value);
                if (phone.length !== 10) return say('10 ank ka mobile number daalo.', 'err');
                state.phone = phone; busy(btn, true, 'Sending...');
                return send(btn);
            }
            const otp = digits($('otp').value);
            if (otp.length !== 6) return say('6 ank ka OTP daalo.', 'err');
            busy(btn, true, 'Verifying...');
            const r = await api('/verify-phone-otp', { body: { phone: state.phone, otp } });
            busy(btn, false);
            if (!r.ok) return say(errText(r), 'err');
            state.notice = 'Mobile verify ho gaya. Ab sign in karo.';
            viewLogin();
        };
    }

    function viewForgot() {
        show(`
            <h1>Reset password</h1>
            <p class="si-sub">Apna email daalo. Account ho to OTP bhej diya jayega.</p>
            <form id="f" novalidate>
                <label for="email">Email</label>
                <input id="email" type="email" autocomplete="email" inputmode="email" autocapitalize="none" required>
                <div class="si-msg" id="siMsg" role="alert"></div>
                <button class="si-btn" type="submit" data-label="Send OTP">Send OTP</button>
            </form>
            <div class="si-links"><button class="si-link" type="button" data-go="login">Back to sign in</button></div>`);
        if (state.email) $('email').value = state.email;
        $('f').onsubmit = async e => {
            e.preventDefault();
            const email = $('email').value.trim().toLowerCase();
            if (!email) return say('Email daalo.', 'err');
            const btn = e.target.querySelector('.si-btn'); busy(btn, true, 'Sending...');
            const r = await api('/forgot-password', { body: { email } });
            busy(btn, false);
            if (!r.ok && errCode(r) !== 'OTP_COOLDOWN') return say(errText(r), 'err');
            state.email = email;
            state.notice = 'Agar ye account hai to OTP bhej diya gaya hai.';
            viewReset();
        };
    }

    function viewReset() {
        show(`
            <h1>Choose a new password</h1>
            <p class="si-sub">Email par aaya OTP aur naya password daalo.</p>
            <form id="f" novalidate>
                <label for="email">Email</label>
                <input id="email" type="email" autocomplete="username" inputmode="email" autocapitalize="none" required>
                <label for="otp">Email OTP</label>
                <input id="otp" class="si-otp" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" required>
                <label for="pw">New password</label>
                <input id="pw" type="password" autocomplete="new-password" required>
                <p class="si-hint">Kam se kam 8 akshar, ek letter aur ek number.</p>
                <div class="si-msg" id="siMsg" role="alert"></div>
                <button class="si-btn" type="submit" data-label="Save new password">Save new password</button>
            </form>
            <div class="si-links"><button class="si-link" type="button" data-go="login">Back to sign in</button></div>`);
        $('email').value = state.email;
        $('otp').oninput = e => { e.target.value = digits(e.target.value).slice(0, 6); };
        $('f').onsubmit = async e => {
            e.preventDefault();
            const email = $('email').value.trim().toLowerCase(), otp = digits($('otp').value), pw = $('pw').value;
            if (!email || otp.length !== 6 || !pw) return say('Email, 6 ank ka OTP aur naya password daalo.', 'err');
            const btn = e.target.querySelector('.si-btn'); busy(btn, true, 'Saving...');
            const r = await api('/reset-password', { body: { email, otp, newPassword: pw } });
            $('pw').value = '';
            busy(btn, false);
            if (!r.ok) return say(errText(r), 'err');
            state.email = email;
            state.notice = 'Password badal gaya. Ab sign in karo.';
            viewLogin();
        };
    }

    function viewLoggedIn(user) {
        show(`
            <h1>You are signed in</h1>
            <p class="si-sub">Account: <b id="who"></b></p>
            <div class="si-msg" id="siMsg" role="alert"></div>
            <button class="si-btn" id="go" type="button" data-label="Continue">Continue</button>
            <button class="si-btn si-btn-line" id="out" type="button" data-label="Sign out">Sign out</button>`);
        $('who').textContent = (user && (user.name + ' (' + user.email + ')')) || 'PremSagar user';
        $('go').onclick = () => window.location.assign(nextUrl());
        $('out').onclick = async e => {
            busy(e.currentTarget, true, 'Signing out...');
            const s = readSession();
            if (s) await api('/logout', { token: s.accessToken, body: { refreshToken: s.refreshToken || undefined } });
            clearSession();
            state.email = '';
            state.notice = 'Sign out ho gaye.';
            viewLogin();
        };
    }

    /* ---------- routing + start ---------- */
    const VIEWS = { login: viewLogin, register: viewRegister, forgot: viewForgot };
    card.addEventListener('click', e => {
        const b = e.target.closest('[data-go]');
        if (b && VIEWS[b.dataset.go]) VIEWS[b.dataset.go]();
    });

    async function start() {
        const wantsRegister = new URLSearchParams(window.location.search).get('mode') === 'register';
        const s = readSession();
        if (!s || !s.accessToken) return wantsRegister ? viewRegister() : viewLogin();
        show('<h1>Checking...</h1><p class="si-sub">Aapka session dekh rahe hain.</p>');
        let r = await api('/me', { method: 'GET', token: s.accessToken });
        if (!r.ok && r.status === 401 && s.refreshToken) {
            const rr = await api('/refresh', { body: { refreshToken: s.refreshToken } });
            if (rr.ok && rr.data.accessToken) {
                saveSession(Object.assign({ user: s.user, refreshToken: s.refreshToken }, rr.data));
                r = await api('/me', { method: 'GET', token: rr.data.accessToken });
            }
        }
        if (r.ok) return viewLoggedIn(r.data.user || s.user);
        if (r.status === 0) return viewLoggedIn(s.user);       // server abhi nahi mil raha: purana naam dikhao
        clearSession();
        wantsRegister ? viewRegister() : viewLogin();
    }
    start();
})();
