'use strict';
/* ==========================================================
   EVENT BUS: services ek doosre ko seedha call karne ke bajay events bhejti hain.
   Jaise: orders -> 'order.placed' -> notifications / shipping apna kaam karte hain.
   Abhi process ke andar chalta hai. Baad me Redis pub/sub se badal sakte ho (interface wahi).
   Ek handler fail ho to baaki par asar nahi padta.
   ========================================================== */
function createBus(logger = console) {
    const subs = {};
    const pending = new Set();
    function run(fn, payload, topic) {
        const p = Promise.resolve().then(() => fn(payload, topic)).catch(e => logger.error('bus handler fail:', topic, e && e.message));
        pending.add(p);
        p.finally(() => pending.delete(p));
        return p;
    }
    return {
        subscribe(topic, fn) { (subs[topic] = subs[topic] || []).push(fn); },
        publish(topic, payload) { const l = subs[topic] || []; l.forEach(fn => setImmediate(() => run(fn, payload, topic))); return l.length; },
        async publishAndWait(topic, payload) { await Promise.all((subs[topic] || []).map(fn => run(fn, payload, topic))); },
        async idle() { while (pending.size) await Promise.all(Array.from(pending)); await new Promise(r => setImmediate(r)); while (pending.size) await Promise.all(Array.from(pending)); }
    };
}
module.exports = { createBus };
