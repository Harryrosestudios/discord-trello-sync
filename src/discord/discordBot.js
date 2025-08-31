const { Client, GatewayIntentBits, ChannelType, ThreadAutoArchiveDuration } = require('discord.js');
const logger = require('../utils/logger');

class DiscordBot {
  constructor(database, config) {
    this.database = database;
    this.config = config;
    this.client = new Client({
      intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMembers
      ]
    });
    this.syncManager = null;
    this.startTime = new Date();
    this.botUserId = null; // Track bot's user ID to ignore own messages
  }

  setSyncManager(syncManager) {
    this.syncManager = syncManager;
  }

  async initialize() {
    this.client.on('ready', () => {
      this.botUserId = this.client.user.id;
      logger.info(`Discord bot logged in as ${this.client.user.tag}`);
    });

    this.client.on('threadCreate', async (thread) => {
      await this.handleThreadCreate(thread);
    });

    this.client.on('threadUpdate', async (oldThread, newThread) => {
      await this.handleThreadUpdate(oldThread, newThread);
    });

    this.client.on('messageCreate', async (message) => {
      await this.handleMessage(message);
    });

    this.client.on('threadDelete', async (thread) => {
      await this.handleThreadDelete(thread);
    });

    await this.client.login(process.env.DISCORD_BOT_TOKEN);
  }

  async handleThreadCreate(thread) {
    try {
      // Check if thread is in the configured forum channel
      if (thread.parentId !== this.config.discord.forumChannelId) {
        return;
      }

      // Check if this thread already has a mapping
      const existingMapping = this.database.getMappingByDiscordId(thread.id);
      if (existingMapping) {
        logger.debug(`Thread ${thread.id} already mapped to Trello card`);
        return;
      }

      // Check if this was created by the bot (prevent loops)
      if (thread.ownerId === this.botUserId) {
        logger.debug(`Thread ${thread.name} was created by bot, skipping to prevent loop`);
        return;
      }

      logger.info(`New forum thread created by user: ${thread.name} (${thread.id})`);
      
      // Get the starter message to use as description
      try {
        await new Promise(resolve => setTimeout(resolve, 1000)); // Small delay to ensure message is available
        const starterMessage = await thread.fetchStarterMessage();
        const description = starterMessage ? starterMessage.content : '';
        
        // Create corresponding Trello card
        if (this.syncManager) {
          await this.syncManager.createTrelloCardFromDiscord(thread, description);
        }
      } catch (error) {
        logger.error('Error fetching starter message:', error);
        // Still create the card without description
        if (this.syncManager) {
          await this.syncManager.createTrelloCardFromDiscord(thread, '');
        }
      }
    } catch (error) {
      logger.error('Error handling thread create:', error);
    }
  }

  async handleThreadUpdate(oldThread, newThread) {
    try {
      // Check if thread is in the configured forum channel
      if (newThread.parentId !== this.config.discord.forumChannelId) {
        return;
      }

      const mapping = this.database.getMappingByDiscordId(newThread.id);
      if (!mapping) {
        logger.debug(`No mapping found for thread ${newThread.id}`);
        return;
      }

      let updates = {};
      let hasChanges = false;

      // Check if name changed
      if (oldThread.name !== newThread.name) {
        logger.info(`Thread name changed: ${oldThread.name} -> ${newThread.name}`);
        updates.name = newThread.name;
        hasChanges = true;
      }

      // Check if archived status changed
      if (oldThread.archived !== newThread.archived) {
        logger.info(`Thread archive status changed: ${newThread.name} - Archived: ${newThread.archived}`);
        if (newThread.archived) {
          updates.closed = true; // Archive the Trello card
        }
        hasChanges = true;
      }

      if (hasChanges && this.syncManager) {
        await this.syncManager.updateTrelloCardFromDiscord(mapping.trelloCardId, updates);
      }
    } catch (error) {
      logger.error('Error handling thread update:', error);
    }
  }

  async handleMessage(message) {
    try {
      // Ignore bot messages (including our own)
      if (message.author.bot) return;

      // Check if message is in a thread
      if (!message.channel.isThread()) return;

      // Check if thread is in the configured forum channel
      if (message.channel.parentId !== this.config.discord.forumChannelId) {
        return;
      }

      // Check if we've already processed this message
      if (this.database.isMessageProcessed(message.id)) {
        return;
      }

      const mapping = this.database.getMappingByDiscordId(message.channel.id);
      if (!mapping) {
        logger.debug(`No mapping found for thread ${message.channel.id}`);
        return;
      }

      logger.info(`New message in thread ${message.channel.name}: ${message.content.substring(0, 50)}...`);

      // Sync message to Trello as comment
      if (this.syncManager) {
        const comment = this.formatDiscordMessageForTrello(message);
        await this.syncManager.addCommentToTrelloCard(mapping.trelloCardId, comment);
        await this.database.addProcessedMessage(message.id);
      }
    } catch (error) {
      logger.error('Error handling message:', error);
    }
  }

  async handleThreadDelete(thread) {
    try {
      if (thread.parentId !== this.config.discord.forumChannelId) {
        return;
      }

      const mapping = this.database.getMappingByDiscordId(thread.id);
      if (mapping) {
        logger.info(`Thread deleted: ${thread.name} - Archiving Trello card`);
        if (this.syncManager) {
          await this.syncManager.archiveTrelloCard(mapping.trelloCardId);
        }
        await this.database.removeMapping(thread.id);
      }
    } catch (error) {
      logger.error('Error handling thread delete:', error);
    }
  }

  formatDiscordMessageForTrello(message) {
    let comment = `**${message.author.username}**: ${message.content}`;
    
    // Add attachments as links
    if (message.attachments.size > 0) {
      comment += '\n\n**Attachments:**';
      message.attachments.forEach(attachment => {
        comment += `\n- [${attachment.name}](${attachment.url})`;
      });
    }

    // Add embeds info
    if (message.embeds.length > 0) {
      comment += '\n\n**Embeds:**';
      message.embeds.forEach(embed => {
        if (embed.title) comment += `\n- ${embed.title}`;
        if (embed.url) comment += ` (${embed.url})`;
      });
    }

    return comment;
  }

  async createThreadFromTrello(card) {
    try {
      const forumChannel = await this.client.channels.fetch(this.config.discord.forumChannelId);
      
      if (!forumChannel || forumChannel.type !== ChannelType.GuildForum) {
        logger.error('Forum channel not found or invalid type');
        return null;
      }

      // Format card description with Discord mention if username is provided
      let content = card.desc || 'No description provided';
      
      // Check if card name starts with "@username:"
      const mentionMatch = card.name.match(/^@(\w+):\s*(.+)/);
      let threadName = card.name;
      
      if (mentionMatch) {
        const username = mentionMatch[1];
        threadName = mentionMatch[2]; // Remove the @username: prefix from thread name
        content = `<@${username}>\n\n${content}`;
      }

      // Create the thread with starter message
      const thread = await forumChannel.threads.create({
        name: threadName.substring(0, 100), // Discord limit
        autoArchiveDuration: ThreadAutoArchiveDuration.OneWeek,
        message: {
          content: content.substring(0, 2000) // Discord message limit
        }
      });

      logger.info(`Created Discord thread: ${thread.name} (${thread.id})`);
      return thread;
    } catch (error) {
      logger.error('Error creating Discord thread:', error);
      return null;
    }
  }

  async addMessageToThread(threadId, content) {
    try {
      const thread = await this.client.channels.fetch(threadId);
      if (!thread || !thread.isThread()) {
        logger.error(`Thread ${threadId} not found`);
        return null;
      }

      const message = await thread.send(content.substring(0, 2000));
      logger.info(`Added message to thread ${thread.name}`);
      
      // Mark this message as processed immediately to prevent echo
      await this.database.addProcessedMessage(message.id);
      
      return message;
    } catch (error) {
      logger.error('Error adding message to thread:', error);
      return null;
    }
  }

  async updateThread(threadId, updates) {
    try {
      const thread = await this.client.channels.fetch(threadId);
      if (!thread || !thread.isThread()) {
        logger.error(`Thread ${threadId} not found`);
        return false;
      }

      if (updates.name) {
        await thread.setName(updates.name.substring(0, 100));
        logger.info(`Updated thread name to: ${updates.name}`);
      }

      if (updates.archived !== undefined) {
        await thread.setArchived(updates.archived);
        logger.info(`Updated thread archived status to: ${updates.archived}`);
      }

      return true;
    } catch (error) {
      logger.error('Error updating thread:', error);
      return false;
    }
  }

  async getForumChannel() {
    try {
      const channel = await this.client.channels.fetch(this.config.discord.forumChannelId);
      return channel;
    } catch (error) {
      logger.error('Error fetching forum channel:', error);
      return null;
    }
  }
}

module.exports = DiscordBot;
