'use strict';
/* ==========================================================
   REPO: har service apni collection sirf yahi interface se chhuti hai.
   mongoRepo(Model)  -> asli (MongoDB Atlas, mongoose)
   memoryRepo()      -> tests / bina database ke dev ke liye
   Interface: find, findOne, insert, updateOne (upsert option), deleteOne, count, ping
   ========================================================== */
function mongoRepo(Model) {
    const plain = d => {
        if (!d) return null;
        const o = d.toObject ? d.toObject() : d;
        o._id = String(o._id);
        delete o.__v;
        return o;
    };
    return {
        async find(filter = {}, { sort = { _id: -1 }, limit = 0, select = '' } = {}) {
            let q = Model.find(filter);
            if (select) q = q.select(select);
            if (sort) q = q.sort(sort);
            if (limit) q = q.limit(limit);
            return (await q.lean()).map(plain);
        },
        async findOne(filter = {}) { return plain(await Model.findOne(filter).lean()); },
        async insert(doc) { return plain(await Model.create(doc)); },
        async updateOne(filter, update, opts = {}) {
            const r = await Model.updateOne(filter, update, { upsert: !!opts.upsert });
            return { matched: r.matchedCount || 0, modified: r.modifiedCount || 0, upserted: r.upsertedCount || 0 };
        },
        async deleteOne(filter) { const r = await Model.deleteOne(filter); return { deleted: r.deletedCount || 0 }; },
        async count(filter = {}) { return Model.countDocuments(filter); },
        async ping() { return true; }
    };
}

function memoryRepo(seed = []) {
    const docs = [];
    let seq = 0;
    const nextId = () => (++seq).toString(16).padStart(24, '0');
    const clone = o => (typeof structuredClone === 'function' ? structuredClone(o) : JSON.parse(JSON.stringify(o)));
    seed.forEach(d => docs.push(Object.assign({ _id: nextId() }, clone(d))));

    const getPath = (o, p) => String(p).split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
    const setPath = (o, p, v) => {
        const ks = String(p).split('.');
        let cur = o;
        ks.slice(0, -1).forEach(k => { if (cur[k] == null || typeof cur[k] !== 'object') cur[k] = {}; cur = cur[k]; });
        cur[ks[ks.length - 1]] = v;
    };
    const isOps = c => c && typeof c === 'object' && !Array.isArray(c) && !(c instanceof Date) && Object.keys(c).some(k => k.startsWith('$'));
    const eq = (k, v, c) => (k === '_id' ? String(v) === String(c) : (Array.isArray(v) && !Array.isArray(c) ? v.includes(c) : v === c));
    function matches(doc, filter) {
        return Object.entries(filter || {}).every(([k, c]) => {
            if (k === '$or') return c.some(f => matches(doc, f));
            if (k === '$and') return c.every(f => matches(doc, f));
            const v = getPath(doc, k);
            if (!isOps(c)) return eq(k, v, c);
            return Object.entries(c).every(([op, x]) => {
                if (op === '$in') return x.some(y => eq(k, v, y));
                if (op === '$nin') return !x.some(y => eq(k, v, y));
                if (op === '$gte') return v >= x;
                if (op === '$gt') return v > x;
                if (op === '$lte') return v <= x;
                if (op === '$lt') return v < x;
                if (op === '$ne') return !eq(k, v, x);
                if (op === '$exists') return (v !== undefined) === x;
                return false;
            });
        });
    }
    function applySelect(doc, select) {
        if (!select) return doc;
        const parts = String(select).split(/\s+/).filter(Boolean);
        if (parts.every(p => p.startsWith('-'))) { parts.forEach(p => { delete doc[p.slice(1)]; }); return doc; }
        const out = { _id: doc._id };
        parts.forEach(p => { if (doc[p] !== undefined) out[p] = doc[p]; });
        return out;
    }
    function applyUpdate(doc, update, inserting) {
        Object.entries(update.$set || {}).forEach(([k, v]) => setPath(doc, k, v));
        Object.entries(update.$inc || {}).forEach(([k, v]) => setPath(doc, k, (Number(getPath(doc, k)) || 0) + v));
        Object.entries(update.$push || {}).forEach(([k, v]) => { const a = getPath(doc, k); if (Array.isArray(a)) a.push(v); else setPath(doc, k, [v]); });
        Object.entries(update.$unset || {}).forEach(([k]) => { const ks = k.split('.'); const last = ks.pop(); const p = ks.length ? getPath(doc, ks.join('.')) : doc; if (p) delete p[last]; });
        if (inserting) Object.entries(update.$setOnInsert || {}).forEach(([k, v]) => setPath(doc, k, v));
    }
    return {
        async find(filter = {}, { sort = { _id: -1 }, limit = 0, select = '' } = {}) {
            let r = docs.filter(d => matches(d, filter));
            if (sort && Object.keys(sort).length) {
                const [[k, dir]] = Object.entries(sort);
                r = r.slice().sort((a, b) => {
                    if (k === '_id') return (dir < 0 ? -1 : 1) * (docs.indexOf(a) - docs.indexOf(b));
                    const x = getPath(a, k), y = getPath(b, k);
                    return (x > y ? 1 : x < y ? -1 : 0) * (dir < 0 ? -1 : 1);
                });
            }
            if (limit) r = r.slice(0, limit);
            return r.map(d => applySelect(clone(d), select));
        },
        async findOne(filter = {}) { const d = docs.find(x => matches(x, filter)); return d ? clone(d) : null; },
        async insert(doc) { const d = Object.assign({ _id: nextId() }, clone(doc)); docs.push(d); return clone(d); },
        async updateOne(filter, update, opts = {}) {
            const d = docs.find(x => matches(x, filter));
            if (d) { const before = JSON.stringify(d); applyUpdate(d, update, false); return { matched: 1, modified: JSON.stringify(d) !== before ? 1 : 0, upserted: 0 }; }
            if (opts.upsert) {
                const nd = { _id: nextId() };
                Object.entries(filter || {}).forEach(([k, v]) => { if (!isOps(v) && !k.startsWith('$')) setPath(nd, k, v); });
                applyUpdate(nd, update, true);
                docs.push(nd);
                return { matched: 0, modified: 0, upserted: 1 };
            }
            return { matched: 0, modified: 0, upserted: 0 };
        },
        async deleteOne(filter) { const i = docs.findIndex(x => matches(x, filter)); if (i < 0) return { deleted: 0 }; docs.splice(i, 1); return { deleted: 1 }; },
        async count(filter = {}) { return docs.filter(d => matches(d, filter)).length; },
        async ping() { return true; }
    };
}

module.exports = { mongoRepo, memoryRepo };
