'use strict';
const core = require('../../core/repo');
const isDupKeyError = e => !!e && (e.code === 11000 || e.code === 11001);
module.exports = Object.assign({}, core, { isDupKeyError: core.isDupKeyError || isDupKeyError });
