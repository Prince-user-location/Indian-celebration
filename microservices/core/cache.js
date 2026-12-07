'use strict';
/* ==========================================================
   CACHE (Redis free). REDIS_URL na ho ya Redis band ho to memory cache chalta hai,
   isliye site kabhi cache ki wajah se nahi rukti.
   Kaam: product list cache, idempotency (double order rokna), rate limit, maps cache/limit, auth certs.
   ========================================================== */
function createMemoryCache() {
    const m = new Map();
    const alive = e => e && (!e.exp || e.exp > Date.now());
    return {
        kind: 'memory',
        async get(k) { const e = m.get(k); if (!alive(e)) { m.delete(k); return null; } return JSON.parse(e.v); },
        async set(k, v, ttl) { m.set(k, { v: JSON.stringify(v), exp: ttl ? Date.now() + ttl * 1000 : 0 }); },
        async setIfAbsent(k, v, ttl) { const e = m.get(k); if (alive(e)) return false; m.set(k, { v: JSON.stringify(v), exp: ttl ? Date.now() + ttl * 1000 : 0 }); return true; },
        async incr(k, ttl) {
            const e = m.get(k);
            if (!alive(e)) { m.set(k, { v: '1', exp: ttl ? Date.now() + ttl * 1000 : 0 }); return 1; }
            const n = Number(JSON.parse(e.v)) + 1; e.v = String(n); return n;
        },
        async del(k) { m.delete(k); },
        async delPrefix(p) { for (const k of Array.from(m.keys())) if (k.startsWith(p)) m.delete(k); },
        async ping() { return true; }
    };
}

// ioredis jaisa client (get/set/incr/expire/del/scan/ping) ko wahi interface dena
function createRedisCache(client, prefix = 'ic:') {
    const K = k => prefix + k;
    return {
        kind: 'redis',
        async get(k) { const v = await client.get(K(k)); return v == null ? null : JSON.parse(v); },
        async set(k, v, ttl) { const s = JSON.stringify(v); if (ttl) await client.set(K(k), s, 'EX', ttl); else await client.set(K(k), s); },
        async setIfAbsent(k, v, ttl) { const r = await client.set(K(k), JSON.stringify(v), 'EX', ttl || 86400, 'NX'); return r === 'OK'; },
        async incr(k, ttl) { const n = await client.incr(K(k)); if (n === 1 && ttl) await client.expire(K(k), ttl); return n; },
        async del(k) { await client.del(K(k)); },
        async delPrefix(p) {
            let cursor = '0';
            do {
                const [next, keys] = await client.scan(cursor, 'MATCH', K(p) + '*', 'COUNT', 100);
                cursor = next;
                if (keys.length) await client.del(...keys);
            } while (cursor !== '0');
        },
        async ping() { return (await client.ping()) === 'PONG'; }
    };
}

// Redis ka koi call fail ho to usi call ke liye memory cache use ho (site na ruke)
function withFallback(primary, fallback, logger = console) {
    let warned = false;
    const wrap = name => async (...args) => {
        try { return await primary[name](...args); }
        catch (e) {
            if (!warned) { warned = true; logger.warn('Redis dikkat, memory cache use ho raha hai:', e.message); }
            return fallback[name](...args);
        }
    };
    const out = { kind: primary.kind };
    ['get', 'set', 'setIfAbsent', 'incr', 'del', 'delPrefix'].forEach(n => { out[n] = wrap(n); });
    out.ping = async () => { try { return await primary.ping(); } catch (e) { return false; } };
    return out;
}

function createCache(config, logger = console) {
    const mem = createMemoryCache();
    if (!config.redisUrl) return mem;
    let IORedis;
    try { IORedis = require('ioredis'); }
    catch (e) { logger.warn('REDIS_URL hai par "ioredis" install nahi hai (npm i ioredis). Memory cache chalega.'); return mem; }
    const client = new IORedis(config.redisUrl, { maxRetriesPerRequest: 2, enableOfflineQueue: false, connectTimeout: 5000 });
    client.on('error', e => logger.warn('Redis error:', e.message));
    return withFallback(createRedisCache(client), mem, logger);
}

module.exports = { createCache, createMemoryCache, createRedisCache, withFallback };
