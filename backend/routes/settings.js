const express = require('express');
const router = express.Router();
const db = require('../config/database');

router.get('/', async (req, res) => {
  try {
    const settings = await db.getMany('SELECT * FROM settings');
    res.json(settings);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.get('/plans', async (req, res) => {
  try {
    const plans = await db.getMany("SELECT key, value FROM settings WHERE key LIKE 'plan_%'");
    const result = {};
    for (const p of plans) {
      result[p.key.replace('plan_', '')] = JSON.parse(p.value || '{}');
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;
