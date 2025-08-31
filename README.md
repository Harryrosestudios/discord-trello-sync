# Discord-Trello Bridge

A robust bidirectional synchronization bot that seamlessly connects Discord forum channels with Trello boards. Each Discord forum thread automatically maps to a Trello card with real-time syncing of messages, comments, and status updates.

## 🚀 What It Does

**Real-time bidirectional sync between Discord forums and Trello boards:**

- 📝 **Create thread in Discord** → Automatically creates Trello card (with description!)
- 📋 **Create card in Trello** → Automatically creates Discord forum thread
- 💬 **Discord messages** → Sync as Trello comments
- 📣 **Trello comments** → Sync as Discord messages  
- 🏷️ **Rename thread/card** → Updates sync both ways
- 📦 **Archive thread/card** → Archives sync both ways
- 📎 **Attachments** → Links included in synced messages
- 👥 **User mentions** → Use `@username: Card Title` in Trello to ping Discord users

## 🛠️ How It Works

The bot maintains persistent mappings between Discord threads and Trello cards, continuously monitoring both platforms for changes:

1. **Discord Events**: Real-time event handling via Discord.js v14
2. **Trello Polling**: Checks for changes every 30 seconds (configurable)
3. **State Tracking**: Prevents infinite loops and duplicate processing
4. **Persistent Storage**: JSON database maintains sync relationships across restarts

### Architecture

```
Discord Forum Channel  ←→  Discord-Trello Bridge  ←→  Trello Board
       │                           │                      │
   Forum Threads               Sync Manager           Trello Cards
   Thread Messages         Bidirectional Logic       Card Comments
   Archive Status              Mapping DB             Archive Status
```

## 📋 Prerequisites

- **Node.js** v16 or higher
- **PM2** (for production deployment)
- **Discord Bot** with forum channel permissions
- **Trello API** credentials (Key + Token)
- **Discord Server** with a forum channel
- **Trello Board** to sync with

## ⚡ Quick Setup

### 1. Installation

```bash
git clone <repository-url>
cd discord-trello-bridge
npm install
npm install -g pm2
```

### 2. Discord Bot Setup

1. Visit [Discord Developer Portal](https://discord.com/developers/applications)
2. Create New Application → Bot → Copy Token
3. Enable **Message Content Intent** and **Server Members Intent**
4. Generate invite URL with permissions:
   - View Channels, Send Messages, Send Messages in Threads
   - Create Public Threads, Manage Threads, Read Message History
5. Invite bot to your server

### 3. Get Discord IDs

Enable Developer Mode in Discord Settings → Advanced:
- **Forum Channel ID**: Right-click forum channel → Copy ID
- **Server ID**: Right-click server name → Copy ID

### 4. Trello API Setup

1. **API Key**: Go to https://trello.com/app-key
2. **API Token**: Click "Token" link → Authorize → Copy token
3. **Board ID**: From URL `https://trello.com/b/BOARD_ID/board-name`

Or use the helper script:
```bash
# After setting up .env file
node get-trello-ids.js
```

### 5. Configuration

```bash
# Copy environment template
cp .env.example .env

# Edit with your credentials
nano .env
```

**`.env` file:**
```env
DISCORD_BOT_TOKEN=your_discord_bot_token
TRELLO_API_KEY=your_trello_api_key
TRELLO_API_TOKEN=your_trello_api_token
DB_FILE=./sync_mappings.json
LOG_LEVEL=info
```

**`config.json` file:**
```json
{
  "discord": {
    "forumChannelId": "your_forum_channel_id",
    "serverId": "your_server_id"
  },
  "trello": {
    "boardId": "your_trello_board_id",
    "listId": "your_default_list_id"
  },
  "sync": {
    "pollInterval": 30000,
    "enableWebhooks": false,
    "webhookPort": 3000,
    "webhookUrl": ""
  }
}
```

## 🚀 Running the Bot

### Development Mode
```bash
node index.js
```

### Production with PM2
```bash
# Start the bot
pm2 start ecosystem.config.js --name "Lakitu-Trello"

# View logs
pm2 logs Lakitu-Trello

# Monitor
pm2 monit

# Restart
pm2 restart Lakitu-Trello

# Setup auto-start on boot
pm2 startup
pm2 save
```

## 📖 Usage Examples

### Creating Synced Content

**From Discord:**
1. Create new thread in forum channel: "Fix login bug"
2. Add description: "Users can't log in with Google OAuth"
3. → **Result**: Trello card created with title "Fix login bug" and description

**From Trello:**
1. Create new card: "@john: Review database schema"
2. → **Result**: Discord thread created, pings @john

### User Mentions

Format Trello card names as: `@discordusername: Task Description`
- Card: `@sarah: Update documentation`
- → Discord thread pings @sarah

### Archive Sync

- Archive Discord thread → Trello card gets archived
- Archive Trello card → Discord thread gets archived

## 🐛 Common Errors & Solutions

### `Trello API error: 401 - invalid key`

**What it means:** Intermittent authentication issues with Trello API

**Possible causes:**
- **API Rate Limiting**: Trello temporarily rejecting requests
- **Token Expiration**: API token may have expired
- **Network Issues**: Temporary connectivity problems
- **Concurrent Requests**: Multiple API calls happening simultaneously

**Solutions:**
1. **Usually self-resolving** - Bot retries on next poll cycle
2. **Check token validity**: Run `node get-trello-ids.js` to test credentials
3. **Regenerate token**: Get new token from https://trello.com/app-key
4. **Increase poll interval**: Edit `pollInterval` in config.json (e.g., 60000 for 1 minute)
5. **Check API usage**: Ensure you're not hitting Trello rate limits

**When to worry:**
- ❌ **Persistent errors** for >5 minutes → Check credentials
- ✅ **Occasional errors** → Normal, bot handles gracefully

### Other Common Issues

**Bot not starting:**
- Verify all environment variables in `.env`
- Check Discord bot token validity
- Ensure proper Discord permissions

**Messages not syncing:**
- Verify forum channel ID is correct
- Check bot has message permissions
- Look for errors in logs

**Infinite loops/duplicates:**
- Clean state: `node cleanup.js`
- Delete duplicate cards manually
- Restart bot fresh

## 📊 Monitoring

### Log Levels
- **info**: Normal operations, sync events
- **warn**: Recoverable issues (like 401 errors)
- **error**: Problems requiring attention
- **debug**: Detailed troubleshooting info

### Key Log Messages
- ✅ `Created Discord thread from Trello card`
- ✅ `Created Trello card from Discord thread`
- ⚠️ `Trello API authentication issue - retrying next poll cycle`
- ❌ `Failed to initialize Trello bot`

## ⚙️ Configuration Options

### Sync Settings
```json
{
  "sync": {
    "pollInterval": 30000,     // Check Trello every 30 seconds
    "enableWebhooks": false,   // Use polling instead of webhooks
    "webhookPort": 3000,       // Port for webhook server (if enabled)
    "webhookUrl": ""           // Public URL for Trello webhooks
  }
}
```

### Performance Tuning
- **Lower pollInterval** (15000) = Faster sync, more API calls
- **Higher pollInterval** (60000) = Slower sync, fewer API calls
- **Webhooks** = Instant Trello updates (requires public URL)

## 🗃️ File Structure

```
discord-trello-bridge/
├── src/
│   ├── discord/discordBot.js    # Discord forum integration
│   ├── trello/trelloBot.js      # Trello API client
│   ├── utils/
│   │   ├── database.js          # Persistent mapping storage
│   │   └── logger.js            # Winston logging system
│   └── syncManager.js           # Bidirectional sync orchestrator
├── index.js                     # Main application entry point
├── ecosystem.config.js          # PM2 deployment configuration
├── config.json                  # Bot configuration (IDs, settings)
├── .env                         # Environment variables (secrets)
├── get-trello-ids.js           # Helper to find board/list IDs
├── cleanup.js                   # Reset bot state utility
└── README.md                    # This documentation
```

## 🔒 Data & Privacy

- **Local Storage**: All mappings stored in local JSON file
- **No Cloud Data**: No external databases or cloud storage
- **Secure Credentials**: API keys stored in `.env` (not committed)
- **Message Content**: Only syncs between your Discord and Trello

## 🛡️ Production Deployment

### PM2 Configuration
```bash
# Start with custom name
pm2 start ecosystem.config.js --name "YourBot-Name"

# Monitor resources
pm2 monit

# Setup auto-restart on server reboot
pm2 startup
pm2 save
```

### Backup Recommendations
- **Backup `.env`** (contains API credentials)
- **Backup `config.json`** (contains channel/board IDs)
- **Backup `sync_mappings.json`** (contains sync relationships)

## 🆘 Troubleshooting Guide

### Debug Mode
```bash
# Run with debug logging
LOG_LEVEL=debug node index.js

# Or with PM2
pm2 start ecosystem.config.js --name "debug-bot" --env development
```

### Reset Everything
```bash
# Clean all state and start fresh
node cleanup.js

# Delete duplicates from Trello manually
# Update config.json if needed
# Restart bot
```

### API Issues
1. **Test credentials**: `node get-trello-ids.js`
2. **Check rate limits**: Space out requests more (increase pollInterval)
3. **Regenerate tokens**: Get fresh Trello API token
4. **Monitor logs**: Watch for patterns in 401 errors

## 📈 Performance Notes

- **Memory Usage**: ~50-100MB typical
- **API Calls**: ~2-4 per minute (30s polling)
- **Response Time**: Discord events instant, Trello updates within 30s
- **Reliability**: Handles network issues and API timeouts gracefully

## 🤝 Contributing

Feel free to submit issues and pull requests! The bot is designed to be easily extensible.

## 📄 License

MIT License - Feel free to use and modify for your needs.

---

**Built with Discord.js v14 and Trello REST API • Self-hosted • Production Ready**
