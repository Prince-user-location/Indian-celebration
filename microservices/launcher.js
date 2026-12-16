'use strict';
/* Ek hi Render service me auth + payment chalane ke liye (free plan).
   RUN_SUBSERVICES=1 ho tabhi server.js isse chalata hai. SUBSERVICES=payment,auth se chuno. */
const { spawn } = require('child_process');
const path = require('path');

const MAIN_PORT = () => String(process.env.PORT || 5000);
const SERVICES = {
    payment: { dir: 'payment', file: 'server.js', env: () => ({ PORT: '4003', ORDER_SERVICE_URL: 'http://127.0.0.1:' + MAIN_PORT() }) },
    auth: { dir: 'auth', file: 'Server.js', env: () => ({ PORT: '8001', AUTH_PORT: '8001' }) }
};

module.exports = function launch() {
    const names = String(process.env.SUBSERVICES || 'payment,auth').split(',').map((s) => s.trim()).filter((n) => SERVICES[n]);
    const kids = new Map();
    let stopping = false;

    const start = (name, delay) => {
        const c = SERVICES[name];
        const env = Object.assign({}, process.env, c.env());
        delete env.ENABLE_DEV_PAGE; delete env.ENABLE_DEV_LOGIN; // live par dev raste band
        const child = spawn(process.execPath, [c.file], { cwd: path.join(__dirname, c.dir), env, stdio: 'inherit' });
        kids.set(name, child);
        const t0 = Date.now();
        child.on('exit', (code, sig) => {
            kids.delete(name);
            if (stopping) return;
            const next = Date.now() - t0 > 60000 ? 2000 : Math.min(delay * 2, 30000);
            console.error('[launcher] ' + name + ' band hua (code ' + code + ', ' + sig + '), ' + next + 'ms me dobara');
            setTimeout(() => start(name, next), next);
        });
        console.log('[launcher] ' + name + ' shuru');
    };

    names.forEach((n) => start(n, 2000));
    const stop = () => { stopping = true; kids.forEach((k) => k.kill('SIGTERM')); };
    process.on('SIGTERM', () => { stop(); process.exit(0); });
    process.on('SIGINT', () => { stop(); process.exit(0); });
    process.on('exit', stop);
};
