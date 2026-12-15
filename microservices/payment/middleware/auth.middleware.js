const jwt = require('jsonwebtoken');
const cfg = require('../config/config');
const { AppError } = require('./error.middleware');
exports.requireAuth = (req, res, next) => {
  const [type, token] = (req.get('authorization') || '').split(' ');
  if (type !== 'Bearer' || !token) throw new AppError(401, 'Unauthorized');
  try {
    const p = jwt.verify(token, cfg.jwtAccessSecret, { algorithms: ['HS256'] });
    req.user = { id: String(p.sub), role: p.role || 'customer' };
  } catch (e) { throw new AppError(401, 'Unauthorized'); }
  next();
};
exports.requireRole = (role) => (req, res, next) => {
  if (!req.user || req.user.role !== role) throw new AppError(403, 'Forbidden');
  next();
};
