const fs = require('fs').promises;
const path = require('path');
const logger = require('./logger');

class Database {
  constructor(filePath) {
    this.filePath = filePath || process.env.DB_FILE || './sync_mappings.json';
    this.data = {
      mappings: [], // { discordThreadId, trelloCardId, lastSyncedDiscord, lastSyncedTrello }
      processedMessages: [], // Track processed Discord messages
      processedActions: [] // Track processed Trello actions
    };
    this.loadData();
  }

  async loadData() {
    try {
      const fileContent = await fs.readFile(this.filePath, 'utf-8');
      this.data = JSON.parse(fileContent);
      logger.info('Database loaded successfully');
    } catch (error) {
      if (error.code === 'ENOENT') {
        logger.info('Database file not found, creating new one');
        await this.saveData();
      } else {
        logger.error('Error loading database:', error);
      }
    }
  }

  async saveData() {
    try {
      await fs.writeFile(this.filePath, JSON.stringify(this.data, null, 2));
      logger.debug('Database saved successfully');
    } catch (error) {
      logger.error('Error saving database:', error);
    }
  }

  async addMapping(discordThreadId, trelloCardId) {
    const existing = this.data.mappings.find(
      m => m.discordThreadId === discordThreadId || m.trelloCardId === trelloCardId
    );
    
    if (!existing) {
      this.data.mappings.push({
        discordThreadId,
        trelloCardId,
        lastSyncedDiscord: new Date().toISOString(),
        lastSyncedTrello: new Date().toISOString(),
        createdAt: new Date().toISOString()
      });
      await this.saveData();
      logger.info(`Added mapping: Discord ${discordThreadId} <-> Trello ${trelloCardId}`);
    }
    return !existing;
  }

  getMapping(id) {
    return this.data.mappings.find(
      m => m.discordThreadId === id || m.trelloCardId === id
    );
  }

  getMappingByDiscordId(discordThreadId) {
    return this.data.mappings.find(m => m.discordThreadId === discordThreadId);
  }

  getMappingByTrelloId(trelloCardId) {
    return this.data.mappings.find(m => m.trelloCardId === trelloCardId);
  }

  async updateLastSynced(id, type) {
    const mapping = this.getMapping(id);
    if (mapping) {
      if (type === 'discord') {
        mapping.lastSyncedDiscord = new Date().toISOString();
      } else if (type === 'trello') {
        mapping.lastSyncedTrello = new Date().toISOString();
      }
      await this.saveData();
    }
  }

  async removeMapping(id) {
    const index = this.data.mappings.findIndex(
      m => m.discordThreadId === id || m.trelloCardId === id
    );
    if (index !== -1) {
      this.data.mappings.splice(index, 1);
      await this.saveData();
      logger.info(`Removed mapping for: ${id}`);
      return true;
    }
    return false;
  }

  isMessageProcessed(messageId) {
    return this.data.processedMessages.includes(messageId);
  }

  async addProcessedMessage(messageId) {
    if (!this.isMessageProcessed(messageId)) {
      this.data.processedMessages.push(messageId);
      // Keep only last 10000 processed messages to prevent infinite growth
      if (this.data.processedMessages.length > 10000) {
        this.data.processedMessages = this.data.processedMessages.slice(-5000);
      }
      await this.saveData();
    }
  }

  isActionProcessed(actionId) {
    return this.data.processedActions.includes(actionId);
  }

  async addProcessedAction(actionId) {
    if (!this.isActionProcessed(actionId)) {
      this.data.processedActions.push(actionId);
      // Keep only last 10000 processed actions to prevent infinite growth
      if (this.data.processedActions.length > 10000) {
        this.data.processedActions = this.data.processedActions.slice(-5000);
      }
      await this.saveData();
    }
  }

  getAllMappings() {
    return this.data.mappings;
  }
}

module.exports = Database;
