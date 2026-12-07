'use strict';
/* ==========================================================
   MINI-EXPRESS: sirf TESTS ke liye. Express ka jitna hissa hamari services use karti hain
   (Router, use/get/post..., :params, json/raw body, error middleware, listen) utna nakli version.
   Asli deployment me npm wala express hi chalta hai.
   ========================================================== */
const http = require('http');

function compile(path, exact) {
    const keys = [];
    const src = path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\/:([^/]+)/g, (_, k) => { keys.push(k); return '/([^/]+)'; }).replace(/\*/g, '.*');
    return { re: new RegExp('^' + (src === '' ? '' : src) + (exact ? '/?$' : '(?=/|$)')), keys };
}

function makeRouter() {
    const stack = [];
    const router = function (req, res, out) { router.handle(req, res, out); };
    router.stack = stack;
    router.use = (a, ...rest) => {
        let path = '', fns;
        if (typeof a === 'string') { path = a.replace(/\/$/, ''); fns = rest; } else fns = [a, ...rest];
        fns.forEach(fn => stack.push({ kind: 'use', path, fn, ...compile(path, false) }));
        return router;
    };
    ['get', 'post', 'put', 'delete', 'patch', 'all', 'options'].forEach(m => {
        router[m] = (path, ...fns) => { fns.forEach(fn => stack.push({ kind: 'route', method: m, path, fn, ...compile(path, true) })); return router; };
    });
    router.handle = (req, res, out) => {
        let i = 0;
        const origUrl = req.url, origBase = req.baseUrl || '';
        const restore = () => { req.url = origUrl; req.baseUrl = origBase; };
        const next = err => {
            const layer = stack[i++];
            if (!layer) { restore(); return out(err); }
            const pathname = req.url.split('?')[0] || '/';
            const isErrHandler = layer.fn.length === 4;
            if (err && !isErrHandler) return next(err);
            if (!err && isErrHandler) return next();
            if (layer.kind === 'route') {
                if (layer.method !== 'all' && layer.method !== req.method.toLowerCase()) return next(err);
                const m = layer.re.exec(pathname);
                if (!m) return next(err);
                req.params = {};
                layer.keys.forEach((k, idx) => { req.params[k] = decodeURIComponent(m[idx + 1]); });
            } else {
                const m = layer.re.exec(pathname);
                if (!m) return next(err);
                if (layer.path) { req.baseUrl = origBase + layer.path; req.url = req.url.slice(layer.path.length) || '/'; if (!req.url.startsWith('/') && !req.url.startsWith('?')) req.url = '/' + req.url; }
            }
            req.path = (req.url.split('?')[0]) || '/';
            try {
                const done = layer.kind === 'use' && layer.fn.stack ? (e) => { req.url = origUrl; req.baseUrl = origBase; next(e); } : next;
                if (err) layer.fn(err, req, res, next);
                else if (layer.fn.handle) layer.fn.handle(req, res, (e) => { req.url = origUrl; req.baseUrl = origBase; next(e); });
                else layer.fn(req, res, done === next ? next : next);
            } catch (e) { next(e); }
        };
        next();
    };
    return router;
}

function augment(req, res, app) {
    req.originalUrl = req.url;
    req.baseUrl = '';
    req.query = Object.fromEntries(new URL(req.url, 'http://x').searchParams);
    req.get = n => req.headers[String(n).toLowerCase()];
    req.protocol = 'http';
    let ip = (req.socket && req.socket.remoteAddress || '').replace('::ffff:', '');
    if (app._trustProxy && req.headers['x-forwarded-for']) ip = String(req.headers['x-forwarded-for']).split(',')[0].trim();
    req.ip = ip;
    res.status = c => { res.statusCode = c; return res; };
    res.set = (k, v) => { res.setHeader(k, v); return res; };
    res.header = res.set;
    res.type = t => { res.setHeader('Content-Type', t === 'json' ? 'application/json' : t.includes('/') ? t : 'text/' + t); return res; };
    res.json = o => { if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(o)); return res; };
    res.send = b => {
        if (b !== null && typeof b === 'object' && !Buffer.isBuffer(b)) return res.json(b);
        if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', Buffer.isBuffer(b) ? 'application/octet-stream' : 'text/html; charset=utf-8');
        res.end(b); return res;
    };
    res.sendStatus = c => { res.statusCode = c; res.end(String(c)); return res; };
}

function express() {
    const app = makeRouter();
    app._trustProxy = false;
    app.set = (k, v) => { if (k === 'trust proxy') app._trustProxy = !!v; return app; };
    app.disable = () => app;
    app.enable = () => app;
    app.handle2 = (req, res) => {
        augment(req, res, app);
        app.handle(req, res, err => {
            if (res.headersSent) return;
            if (err) { res.statusCode = err.status || 500; res.end(String(err.stack || err)); return; }
            res.statusCode = 404; res.setHeader('Content-Type', 'text/plain'); res.end(`Cannot ${req.method} ${req.url}`);
        });
    };
    app.listen = (port, host, cb) => {
        if (typeof host === 'function') { cb = host; host = undefined; }
        const server = http.createServer(app.handle2);
        server.listen(port, host || '127.0.0.1', cb);
        return server;
    };
    return app;
}
express.Router = makeRouter;

function readBody(req, limitBytes) {
    return new Promise((resolve, reject) => {
        const chunks = []; let size = 0;
        req.on('data', c => { size += c.length; if (size > limitBytes) { const e = new Error('too large'); e.type = 'entity.too.large'; e.status = 413; reject(e); req.destroy(); return; } chunks.push(c); });
        req.on('end', () => resolve(Buffer.concat(chunks)));
        req.on('error', reject);
    });
}
const parseLimit = l => { if (typeof l === 'number') return l; const m = /^(\d+)\s*(kb|mb)?$/i.exec(String(l || '100kb')); const n = Number(m[1]); return /mb/i.test(m[2] || '') ? n * 1024 * 1024 : /kb/i.test(m[2] || '') ? n * 1024 : n; };

express.json = (opts = {}) => async (req, res, next) => {
    if (req._bodyRead) return next();
    const ct = String(req.headers['content-type'] || '');
    if (!/json/i.test(ct)) { req.body = req.body || {}; return next(); }
    try {
        const buf = await readBody(req, parseLimit(opts.limit));
        req._bodyRead = true;
        req.body = buf.length ? JSON.parse(buf.toString('utf8')) : {};
        next();
    } catch (e) { if (!e.type) { e.type = 'entity.parse.failed'; e.status = 400; } next(e); }
};
express.raw = (opts = {}) => async (req, res, next) => {
    try { req.body = await readBody(req, parseLimit(opts.limit || '1mb')); req._bodyRead = true; next(); } catch (e) { next(e); }
};
express.urlencoded = () => (req, res, next) => next();
express.static = () => (req, res, next) => next();

module.exports = express;
module.exports.cors = (opts = {}) => (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-admin-key');
    if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
    next();
};
