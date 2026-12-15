Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'x', JWT_ACCESS_SECRET: 'a'.repeat(32), INTERNAL_API_KEY: 'k'.repeat(32), RAZORPAY_KEY_ID: 'rzp_test_x', RAZORPAY_KEY_SECRET: 's'.repeat(20), RAZORPAY_WEBHOOK_SECRET: 'w'.repeat(20), ORDER_SERVICE_URL: 'http://localhost:1' });
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const api = require('supertest')(require('../app'));
const v = require('../services/verification.service');
const token = (role) => jwt.sign({ sub: 'u1', role }, process.env.JWT_ACCESS_SECRET, { expiresIn: '5m' });

test('health ok', async () => assert.equal((await api.get('/health')).status, 200));
test('create needs login', async () => assert.equal((await api.post('/payments/create').send({ orderId: 'x' })).status, 401));
test('create validates body', async () => {
  assert.equal((await api.post('/payments/create').set('Authorization', `Bearer ${token('customer')}`).send({})).status, 400);
});
test('refund is admin only', async () => {
  const r = await api.post('/payments/507f1f77bcf86cd799439011/refund').set('Authorization', `Bearer ${token('customer')}`).send({});
  assert.equal(r.status, 403);
});
test('webhook rejects bad signature', async () => {
  const r = await api.post('/payments/webhook').set('Content-Type', 'application/json').set('x-razorpay-signature', 'bad').send('{}');
  assert.equal(r.status, 400);
});
test('signature helpers', () => {
  const body = Buffer.from('{"a":1}');
  const sig = crypto.createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET).update(body).digest('hex');
  assert.equal(v.verifyWebhookSignature(body, sig), true);
  assert.equal(v.verifyWebhookSignature(body, 'x'.repeat(64)), false);
  const ps = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update('order_1|pay_1').digest('hex');
  assert.equal(v.verifyPaymentSignature('order_1', 'pay_1', ps), true);
  assert.equal(v.verifyPaymentSignature('order_1', 'pay_2', ps), false);
});
