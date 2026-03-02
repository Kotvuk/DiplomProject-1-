const http = require('http');
const { app, initializeServices } = require('./app');
const { setupWebSocket } = require('./services/websocket');
const { checkAlerts } = require('./services/alertChecker');
const { checkTradeTPSL } = require('./services/tradeChecker');
const { checkPendingSignals } = require('./services/signalChecker');

const PORT = process.env.PORT || 3000;
const server = http.createServer(app);

// Setup WebSocket server
setupWebSocket(server);

server.listen(PORT, async () => {
  console.log(`\n🚀 KotvukAI backend running on port ${PORT}`);
  console.log(`📡 WebSocket server ready on ws://localhost:${PORT}`);
  
  // Start periodic checks after server is ready
  setInterval(() => { checkAlerts().catch(e => console.error('Alert check error:', e.message)); }, 30000);
  setInterval(() => { checkTradeTPSL().catch(e => console.error('Trade check error:', e.message)); }, 30000);
  setInterval(() => { checkPendingSignals().catch(e => console.error('Signal check error:', e.message)); }, 60000);
  
  // Initialize Phase 2 services (Telegram Bot, Trading Bots Scheduler)
  try {
    await initializeServices();
  } catch (error) {
    console.error('Phase 2 services initialization error:', error.message);
  }
  
  console.log('\n✅ All services initialized!\n');
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('\n🛑 SIGTERM received, shutting down gracefully...');
  server.close(() => {
    console.log('✅ Server closed');
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  console.log('\n🛑 SIGINT received, shutting down gracefully...');
  server.close(() => {
    console.log('✅ Server closed');
    process.exit(0);
  });
});
