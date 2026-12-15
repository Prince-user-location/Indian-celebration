const router = require('express').Router();
const c = require('../controllers/payment.controller');
const { requireAuth, requireRole } = require('../middleware/auth.middleware');
const { ipLimiter, userLimiter } = require('../middleware/rate-limit.middleware');

router.post('/webhook', c.webhook); // login nahi, signature se verify hota hai
router.use(ipLimiter, requireAuth);
router.post('/create', userLimiter, c.create);
router.post('/verify', userLimiter, c.verify);
router.get('/order/:orderId', c.status);
router.post('/:paymentId/refund', requireRole('admin'), userLimiter, c.refund);
module.exports = router;
