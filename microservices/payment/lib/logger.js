const out = (level, msg, meta) => console[level === 'error' ? 'error' : 'log'](JSON.stringify({ t: new Date().toISOString(), level, msg, ...meta }));
module.exports = { info: (m, x) => out('info', m, x), warn: (m, x) => out('warn', m, x), error: (m, x) => out('error', m, x) };
