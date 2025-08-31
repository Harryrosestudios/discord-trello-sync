const logger = require('./utils/logger');

class SyncManager {
  constructor(discordBot, trelloBot, database) {
    this.discordBot = discordBot;
    this.trelloBot = trelloBot;
    this.database = database;
    this.isProcessing = new Set(); // Track items being processed to prevent loops
    
    // Set references to avoid circular dependencies
    this.discordBot.setSyncManager(this);
    this.trelloBot.setSyncManager(this);
  }

  // Discord -> Trello sync methods
  async createTrelloCardFromDiscord(thread, description) {
    try {
      // Prevent duplicate processing
      if (this.isProcessing.has(`discord-${thread.id}`)) {
        logger.debug(`Already processing Discord thread ${thread.id}`);
        return null;
      }
      
      this.isProcessing.add(`discord-${thread.id}`);
      
      // Create Trello card
      const card = await this.trelloBot.createCard(thread.name, description);
      
      if (card) {
        // Store mapping
        await this.database.addMapping(thread.id, card.id);
        logger.info(`Created Trello card from Discord thread: ${thread.name}`);
      }
      
      this.isProcessing.delete(`discord-${thread.id}`);
      return card;
    } catch (error) {
      this.isProcessing.delete(`discord-${thread.id}`);
      logger.error('Error creating Trello card from Discord:', error);
      return null;
    }
  }

  async updateTrelloCardFromDiscord(cardId, updates) {
    try {
      // Prevent loops during updates
      if (this.isProcessing.has(`trello-${cardId}`)) {
        logger.debug(`Already processing Trello card ${cardId}`);
        return null;
      }
      
      this.isProcessing.add(`trello-${cardId}`);
      
      const card = await this.trelloBot.updateCard(cardId, updates);
      
      if (card) {
        await this.database.updateLastSynced(cardId, 'discord');
        logger.info(`Updated Trello card from Discord: ${updates.name || cardId}`);
      }
      
      this.isProcessing.delete(`trello-${cardId}`);
      return card;
    } catch (error) {
      this.isProcessing.delete(`trello-${cardId}`);
      logger.error('Error updating Trello card from Discord:', error);
      return null;
    }
  }

  async addCommentToTrelloCard(cardId, comment) {
    try {
      const result = await this.trelloBot.addComment(cardId, comment);
      
      if (result) {
        logger.info(`Added comment to Trello card ${cardId}`);
      }
      
      return result;
    } catch (error) {
      logger.error('Error adding comment to Trello card:', error);
      return null;
    }
  }

  async archiveTrelloCard(cardId) {
    try {
      const card = await this.trelloBot.archiveCard(cardId);
      
      if (card) {
        logger.info(`Archived Trello card: ${card.name}`);
      }
      
      return card;
    } catch (error) {
      logger.error('Error archiving Trello card:', error);
      return null;
    }
  }

  // Trello -> Discord sync methods
  async createDiscordThreadFromTrello(card) {
    try {
      // Prevent duplicate processing
      if (this.isProcessing.has(`trello-${card.id}`)) {
        logger.debug(`Already processing Trello card ${card.id}`);
        return null;
      }
      
      this.isProcessing.add(`trello-${card.id}`);
      
      // Create Discord thread
      const thread = await this.discordBot.createThreadFromTrello(card);
      
      if (thread) {
        // Store mapping
        await this.database.addMapping(thread.id, card.id);
        logger.info(`Created Discord thread from Trello card: ${card.name}`);
        
        // Sync existing comments
        await this.syncExistingTrelloComments(card.id, thread.id);
      }
      
      this.isProcessing.delete(`trello-${card.id}`);
      return thread;
    } catch (error) {
      this.isProcessing.delete(`trello-${card.id}`);
      logger.error('Error creating Discord thread from Trello:', error);
      return null;
    }
  }

  async updateDiscordThreadFromTrello(threadId, updates) {
    try {
      // Prevent loops during updates
      if (this.isProcessing.has(`discord-${threadId}`)) {
        logger.debug(`Already processing Discord thread ${threadId}`);
        return false;
      }
      
      this.isProcessing.add(`discord-${threadId}`);
      
      const result = await this.discordBot.updateThread(threadId, updates);
      
      if (result) {
        await this.database.updateLastSynced(threadId, 'trello');
        logger.info(`Updated Discord thread from Trello: ${updates.name || threadId}`);
      }
      
      this.isProcessing.delete(`discord-${threadId}`);
      return result;
    } catch (error) {
      this.isProcessing.delete(`discord-${threadId}`);
      logger.error('Error updating Discord thread from Trello:', error);
      return false;
    }
  }

  async addMessageToDiscordThread(threadId, message) {
    try {
      const result = await this.discordBot.addMessageToThread(threadId, message);
      
      if (result) {
        logger.info(`Added message to Discord thread ${threadId}`);
      }
      
      return result;
    } catch (error) {
      logger.error('Error adding message to Discord thread:', error);
      return null;
    }
  }

  // Helper methods
  async syncExistingTrelloComments(cardId, threadId) {
    try {
      const actions = await this.trelloBot.getCardActions(cardId, 'commentCard');
      
      // Sort by date (oldest first)
      actions.sort((a, b) => new Date(a.date) - new Date(b.date));
      
      for (const action of actions) {
        if (!this.database.isActionProcessed(action.id)) {
          const comment = this.trelloBot.formatTrelloCommentForDiscord(action);
          await this.discordBot.addMessageToThread(threadId, comment);
          await this.database.addProcessedAction(action.id);
        }
      }
      
      logger.info(`Synced ${actions.length} existing comments from Trello to Discord`);
    } catch (error) {
      logger.error('Error syncing existing Trello comments:', error);
    }
  }

  // Initial sync on startup - now more conservative
  async performInitialSync() {
    try {
      logger.info('Performing initial synchronization...');
      
      // Get all existing mappings
      const mappings = this.database.getAllMappings();
      logger.info(`Found ${mappings.length} existing mappings`);
      
      // Don't create new mappings during initial sync - let the event handlers do it
      // This prevents the infinite loop issue
      
      logger.info('Initial synchronization complete - waiting for new events');
    } catch (error) {
      logger.error('Error during initial sync:', error);
    }
  }
}

module.exports = SyncManager;
