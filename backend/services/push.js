/**
 * Push Notification Service
 * Handles push subscriptions and notification sending
 */

const db = require('../config/database');

// VAPID keys (should be generated once and stored securely)
// For production, generate with: npx web-push generate-vapid-keys
const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || 'BJ5IxJBjH9FZWVLbLqj5K5x2XmQ9Zqm7BvJxFvK9Ho7NxnN3YqP3KqP5KqJ7FzMzMzMzMzMzMzMzMzMzMz';
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || '3KqP5KqJ7FzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzM';

// =============================================================================
// SUBSCRIPTION MANAGEMENT
// =============================================================================

/**
 * Save push subscription for a user
 * @param {number} userId 
 * @param {object} subscription 
 */
async function saveSubscription(userId, subscription) {
  try {
    const { endpoint, keys } = subscription;
    
    await db.query(`
      INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (endpoint) DO UPDATE SET
        user_id = $1,
        p256dh = $3,
        auth = $4,
        created_at = CURRENT_TIMESTAMP
    `, [userId, endpoint, keys?.p256dh, keys?.auth]);
    
    console.log(`[Push] Subscription saved for user ${userId}`);
    return { success: true };
  } catch (e) {
    console.error('[Push] Save subscription error:', e);
    return { success: false, error: e.message };
  }
}

/**
 * Remove push subscription
 * @param {number} userId 
 * @param {string} endpoint 
 */
async function removeSubscription(userId, endpoint) {
  try {
    await db.query(
      'DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2',
      [userId, endpoint]
    );
    
    console.log(`[Push] Subscription removed for user ${userId}`);
    return { success: true };
  } catch (e) {
    console.error('[Push] Remove subscription error:', e);
    return { success: false, error: e.message };
  }
}

/**
 * Get all subscriptions for a user
 * @param {number} userId 
 */
async function getUserSubscriptions(userId) {
  try {
    const result = await db.getMany(
      'SELECT endpoint, p256dh, auth, created_at FROM push_subscriptions WHERE user_id = $1',
      [userId]
    );
    return result;
  } catch (e) {
    console.error('[Push] Get subscriptions error:', e);
    return [];
  }
}

/**
 * Get all subscriptions (for broadcast)
 */
async function getAllSubscriptions() {
  try {
    const result = await db.getMany(
      'SELECT user_id, endpoint, p256dh, auth FROM push_subscriptions'
    );
    return result;
  } catch (e) {
    console.error('[Push] Get all subscriptions error:', e);
    return [];
  }
}

// =============================================================================
// NOTIFICATION SENDING
// =============================================================================

/**
 * Send push notification to a specific user
 * @param {number} userId 
 * @param {object} notification 
 */
async function sendToUser(userId, notification) {
  const subscriptions = await getUserSubscriptions(userId);
  
  if (subscriptions.length === 0) {
    console.log(`[Push] No subscriptions for user ${userId}`);
    return { sent: 0 };
  }

  let sent = 0;
  const errors = [];

  for (const sub of subscriptions) {
    try {
      await sendPushNotification(sub, notification);
      sent++;
    } catch (e) {
      errors.push({ endpoint: sub.endpoint, error: e.message });
      
      // Remove invalid subscription
      if (e.statusCode === 410 || e.statusCode === 404) {
        await removeSubscription(userId, sub.endpoint);
      }
    }
  }

  return { sent, errors };
}

/**
 * Send push notification to all users
 * @param {object} notification 
 */
async function broadcast(notification) {
  const subscriptions = await getAllSubscriptions();
  
  let sent = 0;
  const errors = [];

  for (const sub of subscriptions) {
    try {
      await sendPushNotification(sub, notification);
      sent++;
    } catch (e) {
      errors.push({ endpoint: sub.endpoint, error: e.message });
      
      if (e.statusCode === 410 || e.statusCode === 404) {
        await removeSubscription(sub.user_id, sub.endpoint);
      }
    }
  }

  console.log(`[Push] Broadcast: ${sent}/${subscriptions.length} sent`);
  return { sent, total: subscriptions.length, errors };
}

/**
 * Send push notification to subscription
 * @param {object} subscription 
 * @param {object} notification 
 */
async function sendPushNotification(subscription, notification) {
  const { endpoint, p256dh, auth } = subscription;
  
  // For production, use web-push library:
  // const webPush = require('web-push');
  // webPush.setVapidDetails('mailto:support@kotvuk.ai', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  // await webPush.sendNotification(subscription, JSON.stringify(notification));

  // Simulated push (for demo without VAPID setup)
  console.log(`[Push] Would send to ${endpoint}:`, notification.title);
  
  // In production, this would actually send the push
  return { success: true };
}

// =============================================================================
// NOTIFICATION TEMPLATES
// =============================================================================

const NotificationTemplates = {
  priceAlert(pair, price, condition) {
    return {
      title: `🔔 ${pair} Alert`,
      body: `${pair} is now ${condition} $${price}`,
      icon: '/icons/icon-192.svg',
      tag: `price-${pair}`,
      url: `/?panel=charts&symbol=${pair}`,
      requireInteraction: false
    };
  },

  tradingSignal(pair, direction, entry) {
    return {
      title: `📊 Signal: ${pair}`,
      body: `${direction.toUpperCase()} at $${entry}`,
      icon: '/icons/icon-192.svg',
      tag: `signal-${pair}`,
      url: `/?panel=ai`,
      requireInteraction: true
    };
  },

  botAction(botName, action, result) {
    return {
      title: `🤖 Bot: ${botName}`,
      body: `${action} - ${result}`,
      icon: '/icons/icon-192.svg',
      tag: `bot-${botName}`,
      url: `/?panel=bots`
    };
  },

  sentimentAlert(symbol, score, label) {
    return {
      title: `🧠 Sentiment: ${symbol}`,
      body: `Score: ${score} (${label})`,
      icon: '/icons/icon-192.svg',
      tag: `sentiment-${symbol}`,
      url: `/?panel=sentiment`
    };
  },

  whaleAlert(pair, amount, side) {
    return {
      title: `🐋 Whale Alert: ${pair}`,
      body: `$${(amount / 1000000).toFixed(2)}M ${side}`,
      icon: '/icons/icon-192.svg',
      tag: `whale-${pair}`,
      url: `/?panel=whale`,
      requireInteraction: true
    };
  },

  tradeClosed(pair, pnl) {
    const emoji = pnl >= 0 ? '✅' : '❌';
    return {
      title: `${emoji} Trade Closed: ${pair}`,
      body: `P&L: $${pnl.toFixed(2)}`,
      icon: '/icons/icon-192.svg',
      tag: `trade-${pair}`,
      url: `/?panel=trades`
    };
  }
};

// =============================================================================
// EXPORTS
// =============================================================================

module.exports = {
  // Subscription management
  saveSubscription,
  removeSubscription,
  getUserSubscriptions,
  getAllSubscriptions,
  
  // Sending
  sendToUser,
  broadcast,
  sendPushNotification,
  
  // Templates
  NotificationTemplates,
  
  // VAPID
  VAPID_PUBLIC_KEY
};
