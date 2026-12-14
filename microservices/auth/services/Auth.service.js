'use strict';
/* ==========================================================
   AUTH SERVICE: register, OTP verify, account activation, login, refresh, logout, password reset.
   (HTTP ki baat yahan nahi, wo controller me. Database sirf repos se.)
   ========================================================== */
const { AppError } = require('../lib/errors');
const { isDupKeyError } = require('../lib/repo');

function createAuthService({ users, otpService, tokenService, emailService, phoneService, passwordHasher, config, logger, now = Date.now }) {
    const nowDate = () => new Date(now());
    const publicUser = u => ({
        id: String(u._id), name: u.name, email: u.email, phone: u.phone, status: u.status, role: u.role,
        emailVerified: !!u.emailVerified, phoneVerified: !!u.phoneVerified, createdAt: u.createdAt
    });
    const roleFor = email => (config.adminEmails.includes(email) ? 'admin' : 'customer');
    const generic = { message: 'Agar ye account hamare paas hai to OTP bhej diya gaya hai.' };
    const withDev = (base, code) => (config.devEchoOtp && code ? Object.assign({}, base, { devOtp: code }) : base);
    const invalidCreds = () => new AppError('INVALID_CREDENTIALS', 'Email ya password galat hai.', 401);
    const blocked = () => new AppError('ACCOUNT_BLOCKED', 'Ye account block hai. Support se baat karo.', 403);

    function dupToError(e) {
        const key = e && (e.keyPattern ? Object.keys(e.keyPattern)[0] : (/index: (\w+?)_\d/.exec(e.message || '') || [])[1]);
        if (key === 'phone') return new AppError('PHONE_TAKEN', 'Ye mobile number pehle se registered hai.', 409);
        if (key === 'email') return new AppError('EMAIL_TAKEN', 'Ye email pehle se registered hai.', 409);
        return new AppError('DUPLICATE', 'Ye details pehle se registered hain.', 409);
    }

    async function issueEmailOtp(user, purpose) {
        const r = await otpService.issue({ purpose, target: user.email, userId: user._id, withCode: true });
        try { await emailService.sendOtp({ to: user.email, name: user.name, otp: r.code, purpose }); }
        catch (e) { await otpService.discard({ purpose, target: user.email }); throw e; }   // email na gayi to turant dobara try kar sake
        return r;
    }

    // Email + mobile dono verify hon to pending -> active
    async function finishVerification(id) {
        await users.updateOne({ _id: id, status: 'pending', emailVerified: true, ...(config.requirePhoneVerification ? { phoneVerified: true } : {}) }, { $set: { status: 'active', activatedAt: nowDate() } });
        let u = await users.findOne({ _id: id });
        if (u && u.status === 'active' && roleFor(u.email) === 'admin' && u.role !== 'admin') {
            await users.updateOne({ _id: id }, { $set: { role: 'admin' } });
            u = await users.findOne({ _id: id });
        }
        return { emailVerified: !!u.emailVerified, phoneVerified: !!u.phoneVerified, status: u.status, activated: u.status === 'active' };
    }

    /* ---------- 1. Registration ---------- */
    async function register({ name, email, phone, password }) {
        const [byEmail, byPhone] = await Promise.all([users.findOne({ email }), users.findOne({ phone })]);
        if (byEmail && byEmail.status !== 'pending') throw new AppError('EMAIL_TAKEN', 'Ye email pehle se registered hai.', 409);
        if (byPhone && byPhone.status !== 'pending') throw new AppError('PHONE_TAKEN', 'Ye mobile number pehle se registered hai.', 409);
        if (byEmail && byPhone && String(byEmail._id) !== String(byPhone._id)) throw new AppError('DUPLICATE', 'Ye email ya mobile kisi aur adhure account se juda hai.', 409);

        const passwordHash = await passwordHasher.hash(password);
        let user = byEmail || byPhone;
        try {
            if (user) {
                // Adhura (pending) account dobara register: sab kuch naya, aur DONO verification dobara.
                // (Warna koi doosre ka verified email pakad kar apna password laga sakta tha.)
                await users.updateOne({ _id: user._id, status: 'pending' }, { $set: {
                    name, email, phone, passwordHash, emailVerified: false, phoneVerified: false,
                    emailVerifiedAt: null, phoneVerifiedAt: null, firebaseUid: null, failedLoginCount: 0, lockUntil: null
                } });
                user = await users.findOne({ _id: user._id });
            } else {
                user = await users.insert({ name, email, phone, passwordHash, emailVerified: false, phoneVerified: false, status: 'pending', role: 'customer', failedLoginCount: 0 });
            }
        } catch (e) { if (isDupKeyError(e)) throw dupToError(e); throw e; }

        let emailOtpSent = false, retryAfterSec, code;
        try { const r = await issueEmailOtp(user, 'email_verify'); emailOtpSent = true; code = r.code; }
        catch (e) {
            if (!(e instanceof AppError)) throw e;
            if (e.code === 'OTP_COOLDOWN') retryAfterSec = e.extra.retryAfterSec;
            else logger.warn('Registration ke baad email OTP nahi gaya:', e.code);
        }
        const base = { user: publicUser(user), emailOtpSent, next: { verifyEmail: true, verifyPhone: true } };
        if (retryAfterSec) base.retryAfterSec = retryAfterSec;
        return withDev(base, code);
    }

    /* ---------- 2. Email OTP ---------- */
    async function sendEmailOtp({ email }) {
        const user = await users.findOne({ email });
        if (!user || user.emailVerified || user.status === 'blocked') return Object.assign({}, generic);
        const r = await issueEmailOtp(user, 'email_verify');
        return withDev(Object.assign({}, generic, { expiresInSec: r.expiresInSec, cooldownSec: r.cooldownSec }), r.code);
    }

    async function verifyEmailOtp({ email, otp }) {
        const user = await users.findOne({ email });
        if (!user) throw new AppError('OTP_INVALID', 'OTP galat hai ya expire ho gaya.', 400);
        if (user.status === 'blocked') throw blocked();
        if (user.emailVerified) return Object.assign({ alreadyVerified: true }, await finishVerification(user._id));
        await otpService.verify({ purpose: 'email_verify', target: email, code: otp, userId: user._id });
        await users.updateOne({ _id: user._id }, { $set: { emailVerified: true, emailVerifiedAt: nowDate() } });
        return finishVerification(user._id);
    }

    /* ---------- 3. Mobile OTP ---------- */
    async function sendPhoneOtp({ phone }) {
        const user = await users.findOne({ phone });
        if (!user || user.phoneVerified || user.status === 'blocked') return Object.assign({ provider: phoneService.mode }, generic);
        const r = await phoneService.start(user);
        return withDev({ message: generic.message, provider: r.provider, expiresInSec: r.expiresInSec, cooldownSec: r.cooldownSec }, r.code);
    }

    async function verifyPhoneOtp({ phone, otp, idToken }) {
        const user = await users.findOne({ phone });
        if (!user) throw new AppError('OTP_INVALID', 'OTP galat hai ya expire ho gaya.', 400);
        if (user.status === 'blocked') throw blocked();
        if (user.phoneVerified) return Object.assign({ alreadyVerified: true }, await finishVerification(user._id));
        const r = await phoneService.verify({ user, otp, idToken });
        await users.updateOne({ _id: user._id }, { $set: { phoneVerified: true, phoneVerifiedAt: nowDate(), firebaseUid: r.firebaseUid || user.firebaseUid || null } });
        return finishVerification(user._id);
    }

    /* ---------- 4. Login ---------- */
    async function registerFailure(user) {
        await users.updateOne({ _id: user._id }, { $inc: { failedLoginCount: 1 } });
        const fresh = await users.findOne({ _id: user._id });
        if (fresh && fresh.failedLoginCount >= config.login.maxFailures) {
            await users.updateOne({ _id: user._id }, { $set: { lockUntil: new Date(now() + config.login.lockMinutes * 60000), failedLoginCount: 0 } });
        }
    }

    async function startSession(user, meta) {
        const access = tokenService.issueAccess(user);
        const refresh = await tokenService.issueRefresh(user, meta);
        return { user: publicUser(user), accessToken: access.token, expiresIn: access.expiresIn, refresh };
    }

    async function login({ email, password, meta }) {
        const user = await users.findOne({ email });
        if (!user) { await passwordHasher.dummyCompare(password); throw invalidCreds(); }
        if (user.lockUntil && new Date(user.lockUntil).getTime() > now()) {
            const wait = Math.ceil((new Date(user.lockUntil).getTime() - now()) / 1000);
            throw new AppError('ACCOUNT_LOCKED', 'Bahut galat password dala gaya. Thodi der baad try karo.', 429, { retryAfterSec: wait });
        }
        if (!(await passwordHasher.compare(password, user.passwordHash))) { await registerFailure(user); throw invalidCreds(); }
        if (user.status === 'blocked') throw blocked();
        if (user.status !== 'active') {
            throw new AppError('ACCOUNT_PENDING', (config.requirePhoneVerification ? 'Pehle email aur mobile dono verify karo.' : 'Pehle email verify karo.'), 403, { emailVerified: !!user.emailVerified, phoneVerified: !!user.phoneVerified });
        }
        const set = { failedLoginCount: 0, lockUntil: null, lastLoginAt: nowDate() };
        if (roleFor(user.email) === 'admin' && user.role !== 'admin') set.role = 'admin';
        await users.updateOne({ _id: user._id }, { $set: set });
        return startSession(await users.findOne({ _id: user._id }), meta);
    }

    /* ---------- 5. Refresh / Logout ---------- */
    async function refresh({ refreshToken, meta }) {
        const { userId, jti } = await tokenService.consumeRefresh(refreshToken);
        const user = await users.findOne({ _id: userId });
        if (!user) throw new AppError('REFRESH_INVALID', 'Session valid nahi hai. Dobara login karo.', 401);
        if (user.status === 'blocked') { await tokenService.revokeAllForUser(userId); throw blocked(); }
        if (user.status !== 'active') throw new AppError('ACCOUNT_PENDING', 'Account active nahi hai.', 403);
        const session = await startSession(user, meta);
        await tokenService.markReplaced(jti, session.refresh.jti);
        return session;
    }

    async function logout({ refreshToken, allDevices, userId }) {
        if (allDevices) {
            if (!userId) throw new AppError('UNAUTHORIZED', 'Sab device se logout ke liye login chahiye.', 401);
            await tokenService.revokeAllForUser(userId);
        }
        if (refreshToken) await tokenService.revoke(refreshToken);
        return { loggedOut: true };
    }

    /* ---------- 6. Forgot / Reset password ---------- */
    async function forgotPassword({ email }) {
        const user = await users.findOne({ email });
        if (!user || user.status !== 'active') return Object.assign({}, generic);
        try {
            const r = await issueEmailOtp(user, 'password_reset');
            return withDev(Object.assign({}, generic), r.code);
        } catch (e) {
            if (!(e instanceof AppError)) throw e;
            logger.warn('Forgot-password OTP nahi gaya:', e.code);      // jawab same rakhte hain: account hai ya nahi, pata na chale
            return Object.assign({}, generic);
        }
    }

    async function resetPassword({ email, otp, newPassword }) {
        const user = await users.findOne({ email });
        if (!user || user.status !== 'active') throw new AppError('OTP_INVALID', 'OTP galat hai ya expire ho gaya.', 400);
        await otpService.verify({ purpose: 'password_reset', target: email, code: otp, userId: user._id });
        const passwordHash = await passwordHasher.hash(newPassword);
        await users.updateOne({ _id: user._id }, { $set: { passwordHash, failedLoginCount: 0, lockUntil: null } });
        await tokenService.revokeAllForUser(user._id);                  // purane sab login band
        return { passwordReset: true };
    }

    /* ---------- 7. Profile ---------- */
    async function getMe(userId) {
        const user = await users.findOne({ _id: userId });
        if (!user) throw new AppError('UNAUTHORIZED', 'Login karo.', 401);
        if (user.status === 'blocked') throw blocked();
        return { user: publicUser(user) };
    }

    return { register, sendEmailOtp, verifyEmailOtp, sendPhoneOtp, verifyPhoneOtp, login, refresh, logout, forgotPassword, resetPassword, getMe, publicUser };
}
module.exports = { createAuthService };
