'use strict';
/* Chhota logger. LOG_LEVEL=debug|info|warn|error|silent */
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 99 };
function createLogger(level = process.env.LOG_LEVEL || 'info', sink = console) {
    const min = LEVELS[level] != null ? LEVELS[level] : LEVELS.info;
    const out = (lvl, fn) => (...a) => { if (LEVELS[lvl] >= min) sink[fn](`[${new Date().toISOString()}] ${lvl.toUpperCase()}`, ...a); };
    return { debug: out('debug', 'log'), info: out('info', 'log'), warn: out('warn', 'warn'), error: out('error', 'error') };
}
module.exports = { createLogger };
