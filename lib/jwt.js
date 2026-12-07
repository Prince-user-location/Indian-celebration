'use strict';
/* HS256 JWT (bina kisi package ke). auth-service banata hai, gateway-service verify karta hai. */
const crypto = require('crypto');
const b64u = v => Buffer.from(v).toString('base64url');

function sign(payload, secret, ttlSec, now = Date.now) {
    const iat = Math.floor(now() / 1000);
    const head = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const body = b64u(JSON.stringify(Object.assign({}, payload, { iat, exp: iat + ttlSec })));
    const sig = crypto.createHmac('sha256', secret).update(head + '.' + body).digest('base64url');
    return `${head}.${body}.${sig}`;
}

// Sahi aur expire na hua ho to payload, warna null
function verify(token, secret, now = Date.now) {
    if (typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    let head, payload;
    try {
        head = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
        payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    } catch (e) { return null; }
    if (!head || head.alg !== 'HS256') return null;            // alg=none jaisi chalaki band
    const expect = crypto.createHmac('sha256', secret).update(parts[0] + '.' + parts[1]).digest();
    let got;
    try { got = Buffer.from(parts[2], 'base64url'); } catch (e) { return null; }
    if (got.length !== expect.length || !crypto.timingSafeEqual(got, expect)) return null;
    if (!payload.exp || payload.exp * 1000 <= now()) return null;
    return payload;
}
module.exports = { sign, verify };
