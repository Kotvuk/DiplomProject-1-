/**
 * Trading Bots API Routes
 */

const express = require('express');
const router = express.Router();
const {
  createBot,
  getUserBots,
  getBot,
  startBot,
  stopBot,
  deleteBot,
  updateBot,
  performSelfAnalysis,
  BOT_CONFIG
} = require('../services/tradingBots');
const { STRATEGIES } = require('../services/backtesting');

// =============================================================================
// GET USER BOTS
// =============================================================================

router.get('/', async (req, res) => {
  try {
    const userId = req.user?.id;
    
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    
    const bots = await getUserBots(userId);
    res.json(bots);
    
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// =============================================================================
// GET BOT BY ID
// =============================================================================

router.get('/:id', async (req, res) => {
  try {
    const userId = req.user?.id;
    const botId = req.params.id;
    
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    
    const bot = await getBot(botId, userId);
    
    if (!bot) {
      return res.status(404).json({ error: 'Bot not found' });
    }
    
    res.json(bot);
    
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// =============================================================================
// CREATE BOT
// =============================================================================

router.post('/', async (req, res) => {
  try {
    const userId = req.user?.id;
    
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    
    const bot = await createBot(userId, req.body);
    res.status(201).json(bot);
    
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// =============================================================================
// START BOT
// =============================================================================

router.post('/:id/start', async (req, res) => {
  try {
    const userId = req.user?.id;
    const botId = req.params.id;
    
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    
    const result = await startBot(botId, userId);
    res.json(result);
    
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// =============================================================================
// STOP BOT
// =============================================================================

router.post('/:id/stop', async (req, res) => {
  try {
    const userId = req.user?.id;
    const botId = req.params.id;
    
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    
    const result = await stopBot(botId, userId);
    res.json(result);
    
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// =============================================================================
// UPDATE BOT
// =============================================================================

router.patch('/:id', async (req, res) => {
  try {
    const userId = req.user?.id;
    const botId = req.params.id;
    
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    
    const bot = await updateBot(botId, userId, req.body);
    res.json(bot);
    
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// =============================================================================
// DELETE BOT
// =============================================================================

router.delete('/:id', async (req, res) => {
  try {
    const userId = req.user?.id;
    const botId = req.params.id;
    
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    
    const result = await deleteBot(botId, userId);
    res.json(result);
    
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// =============================================================================
// SELF-ANALYSIS
// =============================================================================

router.post('/:id/analyze', async (req, res) => {
  try {
    const userId = req.user?.id;
    const botId = req.params.id;
    
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    
    // Verify ownership
    const bot = await getBot(botId, userId);
    if (!bot) {
      return res.status(404).json({ error: 'Bot not found' });
    }
    
    const analysis = await performSelfAnalysis(botId);
    res.json(analysis);
    
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// =============================================================================
// GET AVAILABLE STRATEGIES
// =============================================================================

router.get('/meta/strategies', (req, res) => {
  const strategies = Object.entries(STRATEGIES).map(([key, value]) => ({
    id: key,
    name: value.name,
    description: value.description,
    params: value.params
  }));
  
  res.json(strategies);
});

// =============================================================================
// GET CONFIG
// =============================================================================

router.get('/meta/config', (req, res) => {
  res.json({
    maxBotsPerUser: BOT_CONFIG.maxBotsPerUser,
    minCapital: BOT_CONFIG.minCapital,
    maxLeverage: BOT_CONFIG.maxLeverage,
    defaultRiskPerTrade: BOT_CONFIG.defaultRiskPerTrade
  });
});

module.exports = router;
