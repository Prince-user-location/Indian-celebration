'use strict';
/* ==========================================================
   REGISTRY: ek service doosri service ko `svc('catalog')` se maangti hai.
   - Default: usi process ki local api
   - SERVICE_URLS me us service ka URL ho to: wahi methods, par HTTP (RPC) se
   Isse "kisi ka database seedha na chhuna" ka rule code me hi lagu rehta hai.
   ========================================================== */
const { createRemoteClient } = require('./rpc');

function createRegistry({ config, http }) {
    const entries = {};
    const remotes = {};
    return {
        register(name, api, methods) { entries[name] = { api, methods }; },
        get(name) {
            const e = entries[name];
            if (!e) throw new Error(`Service "${name}" register nahi hai`);
            const url = config.serviceUrls && config.serviceUrls[name];
            if (url) return remotes[name] || (remotes[name] = createRemoteClient(url, config.internalKey, e.methods, http));
            return e.api;
        },
        names() { return Object.keys(entries); },
        entry(name) { return entries[name]; }
    };
}
module.exports = { createRegistry };
