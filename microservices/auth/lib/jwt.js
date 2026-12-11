'use strict';
/* Chhota HS256 JWT. sign(payload, secret, ttlSec, now) aur verify(token, secret, now) -> payload ya null */
const crypto = require('crypto');
const b64u = v => Buffer.from(v).toString('base64url');
const HEADER = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
const sig = (data, secret) => crypto.createHmac('sha256', String(secret)).update(data).digest('base64url');

function sign(payload, secret, ttlSec, now = Date.now) {
    if (!secret) throw new Error('JWT secret missing');
    const iat = Math.floor(now() / 1000);
    const body = b64u(JSON.stringify(Object.assign({}, payload, { iat, exp: iat + Number(ttlSec) })));
    const data = HEADER + '.' + body;
    return data + '.' + sig(data, secret);
}

function verify(token, secret, now = Date.now) {
    if (typeof token !== 'string' || !secret) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [h, b, s] = parts;
    if (h !== HEADER) return null;                       // sirf HS256 (alg=none band)
    const x = Buffer.from(s), y = Buffer.from(sig(h + '.' + b, secret));
    if (x.length !== y.length || !crypto.timingSafeEqual(x, y)) return null;
    let p;
    try { p = JSON.parse(Buffer.from(b, 'base64url').toString('utf8')); } catch (e) { return null; }
    if (!p || typeof p.exp !== 'number' || p.exp <= Math.floor(now() / 1000)) return null;
    return p;
}

module.exports = { sign, verify };
