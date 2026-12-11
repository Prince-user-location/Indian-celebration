'use strict';
/* Base URL: /auth. Har route: rate limit -> (origin check) -> validation -> controller */
const express = require('express');
const { authenticate, optionalAuthenticate, originGuard } = require('../middleware/Auth.middleware');
const { validate, schemas } = require('../validators/Auth.validator');

module.exports = function authRoutes({ controller, limiter, tokenService, config }) {
    const r = express.Router();
    const auth = authenticate(tokenService);
    const optionalAuth = optionalAuthenticate(tokenService);
    const origin = originGuard(config.allowedOrigins);
    const emailKey = req => (typeof (req.body && req.body.email) === 'string' ? req.body.email.trim().toLowerCase().slice(0, 254) : '') || 'none';

    r.post('/register', limiter('register'), validate(schemas.register), controller.register);
    r.post('/send-email-otp', limiter('sendOtp'), validate(schemas.sendEmailOtp), controller.sendEmailOtp);
    r.post('/verify-email-otp', limiter('verifyOtp'), validate(schemas.verifyEmailOtp), controller.verifyEmailOtp);
    r.post('/send-phone-otp', limiter('sendOtp'), validate(schemas.sendPhoneOtp), controller.sendPhoneOtp);
    r.post('/verify-phone-otp', limiter('verifyOtp'), validate(schemas.verifyPhoneOtp), controller.verifyPhoneOtp);
    r.post('/login', limiter('login'), limiter('loginEmail', { by: 'email', keyFn: emailKey }), validate(schemas.login), controller.login);
    r.post('/refresh', limiter('refresh'), origin, validate(schemas.refresh), controller.refresh);
    r.post('/logout', limiter('refresh'), origin, optionalAuth, validate(schemas.logout), controller.logout);
    r.post('/forgot-password', limiter('forgot'), validate(schemas.forgotPassword), controller.forgotPassword);
    r.post('/reset-password', limiter('reset'), validate(schemas.resetPassword), controller.resetPassword);
    r.get('/me', limiter('me'), auth, controller.me);
    return r;
};
