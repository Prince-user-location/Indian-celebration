const express = require('express');
const path = require('path');
const jwt = require('jsonwebtoken');
const cfg = require('../config/config');
const router = express.Router();
const LOCAL = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
// sirf isi phone/computer se
router.use((req, res, next) => (LOCAL.includes(req.socket.remoteAddress) ? next() : res.status(403).end()));
router.get('/token', (req, res) => res.json({ token: jwt.sign({ sub: 'u1', role: 'customer' }, cfg.jwtAccessSecret, { expiresIn: '15m' }) }));
router.use(express.static(path.join(__dirname, '..', 'dev')));
module.exports = router;
