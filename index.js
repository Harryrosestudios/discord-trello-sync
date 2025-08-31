require('dotenv').config();
const fs = require('fs');
const path = require('path');
const express = require('express');
const bodyParser = require('body-parser');

const logger = require('./src/utils/logger');
const Database = require('./src/utils/database');
const DiscordBot = require('./src/discord/discordBot');
const TrelloBot = require('./src/trello/trelloBot');
const SyncManager = require('./src/syncManager');

// Load configuration
let config;
try {
  config = JSON.parse(fs.readFileSync('./config.json', 'utf-8'));
  logger.info('Configuration loaded successfully');
} catch (error) {
  logger.error('Failed to load config.json:', error);
  process.exit(1);
}

// Validate environment variables
const requiredEnvVars = ['DISCORD_BOT_TOKEN', 'TRELLO_API_KEY', 'TRELLO_API_TOKEN'];
for (const envVar of requiredEnvVars) {
  if (!process.env[envVar]) {
    logger.error(`Missing required environment variable: ${envVar}`);
    logger.error('Please copy .env.example to .env and fill in the required values');
    process.exit(1);
  }
}

// Initialize database
const database = new Database(process.env.DB_FILE);

// Initialize bots
const discordBot = new DiscordBot(database, config);
const trelloBot = new TrelloBot(database, config);

// Initialize sync manager
const syncManager = new SyncManager(discordBot, trelloBot, database);

// Setup webhook server if enabled
let webhookServer;
if (config.sync.enableWebhooks) {
  const app = express();
  app.use(bodyParser.json());

  // Trello webhook endpoint
  app.head('/trello-webhook', (req, res) => {
    // Trello webhook verification
    res.status(200).send();
  });

  app.post('/trello-webhook', async (req, res) => {
    try {
      await trelloBot.handleWebhook(req.body);
      res.status(200).send('OK');
    } catch (error) {
      logger.error('Error handling Trello webhook:', error);
      res.status(500).send('Error');
    }
  });

  // Health check endpoint
  app.get('/health', (req, res) => {
    res.json({
      status: 'ok',
      uptime: process.uptime(),
      timestamp: new Date().toISOString()
    });
  });

  const port = config.sync.webhookPort || 3000;
  webhookServer = app.listen(port, () => {
    logger.info(`Webhook server listening on port ${port}`);
  });
}

// Graceful shutdown handler
async function gracefulShutdown(signal) {
  logger.info(`Received ${signal}, shutting down gracefully...`);
  
  try {
    // Close Discord connection
    if (discordBot.client) {
      discordBot.client.destroy();
      logger.info('Discord bot disconnected');
    }

    // Close webhook server
    if (webhookServer) {
      webhookServer.close();
      logger.info('Webhook server closed');
    }

    // Save database
    await database.saveData();
    logger.info('Database saved');

    process.exit(0);
  } catch (error) {
    logger.error('Error during shutdown:', error);
    process.exit(1);
  }
}

// Register shutdown handlers
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Handle uncaught exceptions
process.on('uncaughtException', (error) => {
  logger.error('Uncaught exception:', error);
  gracefulShutdown('uncaughtException');
});

process.on('unhandledRejection', (reason, promise) => {
  logger.error('Unhandled rejection at:', promise, 'reason:', reason);
});

// Start the bot
async function start() {
  try {
    logger.info('Starting Discord-Trello Sync Bot...');
    
    // Initialize Discord bot
    await discordBot.initialize();
    
    // Initialize Trello bot
    await trelloBot.initialize();
    
    // Perform initial sync after a short delay to ensure everything is ready
    setTimeout(async () => {
      await syncManager.performInitialSync();
    }, 5000);
    
    logger.info('Bot started successfully!');
    logger.info(`Discord Forum Channel: ${config.discord.forumChannelId}`);
    logger.info(`Trello Board: ${config.trello.boardId}`);
    logger.info(`Sync interval: ${config.sync.pollInterval}ms`);
    
  } catch (error) {
    logger.error('Failed to start bot:', error);
    process.exit(1);
  }
}

// Start the application
start();
