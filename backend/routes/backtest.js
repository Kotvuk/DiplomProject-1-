/**
 * Backtesting API Routes
 * 
 * Endpoints for running backtests, viewing history, and optimization
 */

const express = require('express');
const router = express.Router();
const {
  runBacktest,
  getBacktestHistory,
  getAIBacktestAnalysis,
  optimizeStrategy,
  STRATEGIES,
  BACKTEST_CONFIG
} = require('../services/backtesting');

// Whitelist of allowed symbols
const ALLOWED_SYMBOLS = [
  'BTCUSDT', 'ETHUSDT', 'BNBUSDT', 'XRPUSDT', 'ADAUSDT',
  'SOLUSDT', 'DOGEUSDT', 'DOTUSDT', 'AVAXUSDT', 'MATICUSDT',
  'LINKUSDT', 'ATOMUSDT', 'UNIUSDT', 'LTCUSDT', 'BCHUSDT',
  'NEARUSDT', 'APTUSDT', 'ARBUSDT', 'OPUSDT', 'INJUSDT'
];

const ALLOWED_INTERVALS = ['1m', '5m', '15m', '1h', '4h', '1d'];

// =============================================================================
// GET STRATEGIES LIST
// =============================================================================

router.get('/strategies', (req, res) => {
  const strategies = Object.entries(STRATEGIES).map(([key, value]) => ({
    id: key,
    name: value.name,
    description: value.description,
    params: value.params
  }));
  
  res.json(strategies);
});

// =============================================================================
// RUN BACKTEST
// =============================================================================

router.post('/run', async (req, res) => {
  try {
    const {
      symbol,
      interval,
      days,
      strategy,
      capital,
      leverage,
      riskPerTrade,
      params
    } = req.body;
    
    // Validation
    if (!symbol || !ALLOWED_SYMBOLS.includes(symbol)) {
      return res.status(400).json({ 
        error: 'Invalid symbol',
        allowedSymbols: ALLOWED_SYMBOLS 
      });
    }
    
    if (interval && !ALLOWED_INTERVALS.includes(interval)) {
      return res.status(400).json({ 
        error: 'Invalid interval',
        allowedIntervals: ALLOWED_INTERVALS 
      });
    }
    
    if (!strategy || !STRATEGIES[strategy]) {
      return res.status(400).json({ 
        error: 'Invalid strategy',
        availableStrategies: Object.keys(STRATEGIES)
      });
    }
    
    // Run backtest
    const result = await runBacktest({
      symbol,
      interval: interval || '1h',
      days: parseInt(days) || 90,
      strategyName: strategy,
      capital: parseFloat(capital) || BACKTEST_CONFIG.defaultCapital,
      leverage: parseFloat(leverage) || 1,
      riskPerTrade: parseFloat(riskPerTrade) || BACKTEST_CONFIG.riskPerTrade,
      params,
      userId: req.user?.id
    });
    
    res.json(result);
    
  } catch (error) {
    console.error('Backtest error:', error);
    res.status(500).json({ error: error.message });
  }
});

// =============================================================================
// RUN BACKTEST WITH AI ANALYSIS
// =============================================================================

router.post('/run-with-analysis', async (req, res) => {
  try {
    const {
      symbol,
      interval,
      days,
      strategy,
      capital,
      leverage,
      riskPerTrade,
      params
    } = req.body;
    
    // Validation
    if (!symbol || !ALLOWED_SYMBOLS.includes(symbol)) {
      return res.status(400).json({ error: 'Invalid symbol' });
    }
    
    if (!strategy || !STRATEGIES[strategy]) {
      return res.status(400).json({ error: 'Invalid strategy' });
    }
    
    // Run backtest
    const result = await runBacktest({
      symbol,
      interval: interval || '1h',
      days: parseInt(days) || 90,
      strategyName: strategy,
      capital: parseFloat(capital) || BACKTEST_CONFIG.defaultCapital,
      leverage: parseFloat(leverage) || 1,
      riskPerTrade: parseFloat(riskPerTrade) || BACKTEST_CONFIG.riskPerTrade,
      params,
      userId: req.user?.id
    });
    
    // Get AI analysis
    const aiAnalysis = await getAIBacktestAnalysis(result);
    
    res.json({
      ...result,
      aiAnalysis
    });
    
  } catch (error) {
    console.error('Backtest with analysis error:', error);
    res.status(500).json({ error: error.message });
  }
});

// =============================================================================
// GET BACKTEST HISTORY
// =============================================================================

router.get('/history', async (req, res) => {
  try {
    const userId = req.user?.id;
    const limit = parseInt(req.query.limit) || 20;
    
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    
    const history = await getBacktestHistory(userId, limit);
    res.json(history);
    
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// =============================================================================
// OPTIMIZE STRATEGY
// =============================================================================

router.post('/optimize', async (req, res) => {
  try {
    const {
      symbol,
      interval,
      days,
      strategy,
      paramRanges
    } = req.body;
    
    if (!symbol || !ALLOWED_SYMBOLS.includes(symbol)) {
      return res.status(400).json({ error: 'Invalid symbol' });
    }
    
    if (!strategy || !STRATEGIES[strategy]) {
      return res.status(400).json({ error: 'Invalid strategy' });
    }
    
    const result = await optimizeStrategy(
      strategy,
      symbol,
      interval || '1h',
      days || 90,
      paramRanges
    );
    
    res.json(result);
    
  } catch (error) {
    console.error('Optimization error:', error);
    res.status(500).json({ error: error.message });
  }
});

// =============================================================================
// QUICK BACKTEST (Pre-configured)
// =============================================================================

router.post('/quick', async (req, res) => {
  try {
    const { symbol } = req.body;
    
    if (!symbol || !ALLOWED_SYMBOLS.includes(symbol)) {
      return res.status(400).json({ error: 'Invalid symbol' });
    }
    
    // Run all strategies and return comparison
    const results = [];
    
    for (const strategyName of Object.keys(STRATEGIES)) {
      try {
        const result = await runBacktest({
          symbol,
          interval: '1h',
          days: 30,
          strategyName,
          capital: 5000,
          userId: req.user?.id
        });
        
        results.push({
          strategy: strategyName,
          strategyName: result.strategyName,
          winRate: result.metrics.winRate,
          roi: result.metrics.roi,
          profitFactor: result.metrics.profitFactor,
          tradesCount: result.tradesCount
        });
        
      } catch (e) {
        console.error(`Quick backtest error for ${strategyName}:`, e.message);
      }
    }
    
    // Sort by ROI
    results.sort((a, b) => b.roi - a.roi);
    
    res.json({
      symbol,
      results,
      bestStrategy: results[0]
    });
    
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// =============================================================================
// GET ALLOWED SYMBOLS
// =============================================================================

router.get('/symbols', (req, res) => {
  res.json({
    symbols: ALLOWED_SYMBOLS,
    intervals: ALLOWED_INTERVALS
  });
});

// =============================================================================
// GET CONFIG
// =============================================================================

router.get('/config', (req, res) => {
  res.json({
    defaultCapital: BACKTEST_CONFIG.defaultCapital,
    defaultPeriod: BACKTEST_CONFIG.defaultPeriod,
    feePercent: BACKTEST_CONFIG.feePercent,
    maxPositions: BACKTEST_CONFIG.maxPositions,
    riskPerTrade: BACKTEST_CONFIG.riskPerTrade
  });
});

module.exports = router;
