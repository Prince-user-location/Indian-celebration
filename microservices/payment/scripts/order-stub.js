// Sirf local test ke liye: asli Order service nahi hai
const express = require('express');
express()
  .get('/internal/orders/:id', (req, res) => {
    if (req.get('x-internal-key') !== process.env.INTERNAL_API_KEY) return res.status(403).end();
    res.json({ id: req.params.id, userId: process.env.STUB_USER_ID, amount: Number(process.env.STUB_AMOUNT || 499), status: 'pending_payment' });
  })
  .post('/internal/orders/:id/payment', (req, res) => res.json({ ok: true }))
  .listen(4002, () => console.log('order stub on 4002'));
