const fetch = require('node-fetch');
const logger = require('../utils/logger');

class TrelloBot {
  constructor(database, config) {
    this.database = database;
    this.config = config;
    this.apiKey = process.env.TRELLO_API_KEY;
    this.apiToken = process.env.TRELLO_API_TOKEN;
    this.baseUrl = 'https://api.trello.com/1';
    this.syncManager = null;
    this.webhookId = null;
    this.startTime = new Date();
    this.lastPolledCards = new Map(); // Track card states to detect changes
  }

  setSyncManager(syncManager) {
    this.syncManager = syncManager;
  }

  async makeRequest(method, endpoint, body = null) {
    const url = `${this.baseUrl}${endpoint}`;
    const params = new URLSearchParams({
      key: this.apiKey,
      token: this.apiToken
    });

    const options = {
      method,
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json'
      }
    };

    if (body) {
      options.body = JSON.stringify(body);
    }

    try {
      const response = await fetch(`${url}?${params}`, options);
      
      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Trello API error: ${response.status} - ${errorText}`);
      }

      const contentType = response.headers.get('content-type');
      if (contentType && contentType.includes('application/json')) {
        return await response.json();
      }
      return await response.text();
    } catch (error) {
      logger.error(`Trello API request failed: ${error.message}`);
      throw error;
    }
  }

  async initialize() {
    try {
      // Test API credentials
      const member = await this.makeRequest('GET', '/members/me');
      logger.info(`Trello bot initialized for user: ${member.username}`);

      // Verify board exists
      const board = await this.makeRequest('GET', `/boards/${this.config.trello.boardId}`);
      logger.info(`Connected to Trello board: ${board.name}`);

      // Get lists on the board
      const lists = await this.makeRequest('GET', `/boards/${this.config.trello.boardId}/lists`);
      if (lists.length > 0 && !this.config.trello.listId) {
        this.config.trello.listId = lists[0].id;
        logger.info(`Using first list as default: ${lists[0].name}`);
      }

      // Initialize card states tracking
      await this.initializeCardStates();

      // Setup webhook if enabled
      if (this.config.sync.enableWebhooks && this.config.sync.webhookUrl) {
        await this.setupWebhook();
      }

      // Start polling
      this.startPolling();
    } catch (error) {
      logger.error('Failed to initialize Trello bot:', error);
      throw error;
    }
  }

  async initializeCardStates() {
    try {
      const cards = await this.makeRequest('GET', `/boards/${this.config.trello.boardId}/cards`);
      
      logger.info(`Initializing tracking for ${cards.length} existing cards`);
      
      for (const card of cards) {
        this.lastPolledCards.set(card.id, {
          name: card.name,
          desc: card.desc,
          closed: card.closed,
          dateLastActivity: card.dateLastActivity
        });
      }
      
      logger.info('Card state tracking initialized');
    } catch (error) {
      logger.error('Error initializing card states:', error);
    }
  }

  async setupWebhook() {
    try {
      // Delete existing webhooks for this model
      const existingWebhooks = await this.makeRequest('GET', `/tokens/${this.apiToken}/webhooks`);
      for (const webhook of existingWebhooks) {
        if (webhook.idModel === this.config.trello.boardId) {
          await this.makeRequest('DELETE', `/webhooks/${webhook.id}`);
          logger.info(`Deleted existing webhook: ${webhook.id}`);
        }
      }

      // Create new webhook
      const webhook = await this.makeRequest('POST', '/webhooks', {
        description: 'Discord-Trello Sync Bot',
        callbackURL: `${this.config.sync.webhookUrl}/trello-webhook`,
        idModel: this.config.trello.boardId
      });

      this.webhookId = webhook.id;
      logger.info(`Created Trello webhook: ${webhook.id}`);
    } catch (error) {
      logger.error('Failed to setup Trello webhook:', error);
    }
  }

  startPolling() {
    // Poll for changes periodically
    setInterval(async () => {
      await this.checkForUpdates();
    }, this.config.sync.pollInterval || 30000);

    // Initial check after a delay
    setTimeout(() => {
      this.checkForUpdates();
    }, 10000); // Longer delay to ensure Discord is ready
  }

  async checkForUpdates() {
    try {
      const cards = await this.makeRequest('GET', `/boards/${this.config.trello.boardId}/cards`);
      
      for (const card of cards) {
        const mapping = this.database.getMappingByTrelloId(card.id);
        const lastKnownState = this.lastPolledCards.get(card.id);
        
        if (!mapping) {
          // Check if this is a truly new card (not in our tracking)
          if (!lastKnownState) {
            logger.info(`Found new Trello card: ${card.name}`);
            if (this.syncManager) {
              await this.syncManager.createDiscordThreadFromTrello(card);
            }
            // Add to tracking
            this.lastPolledCards.set(card.id, {
              name: card.name,
              desc: card.desc,
              closed: card.closed,
              dateLastActivity: card.dateLastActivity
            });
          }
        } else {
          // Check for actual changes in mapped cards
          if (lastKnownState) {
            let hasChanges = false;
            const updates = {};
            
            if (lastKnownState.name !== card.name) {
              updates.name = card.name;
              hasChanges = true;
            }
            
            if (lastKnownState.closed !== card.closed) {
              updates.archived = card.closed;
              hasChanges = true;
            }
            
            if (hasChanges) {
              logger.info(`Trello card changed: ${card.name}`, updates);
              if (this.syncManager) {
                await this.syncManager.updateDiscordThreadFromTrello(mapping.discordThreadId, updates);
              }
            }
            
            // Update our tracking
            this.lastPolledCards.set(card.id, {
              name: card.name,
              desc: card.desc,
              closed: card.closed,
              dateLastActivity: card.dateLastActivity
            });
          }
        }
      }

      // Check for deleted cards
      for (const [cardId, state] of this.lastPolledCards) {
        const stillExists = cards.find(c => c.id === cardId);
        if (!stillExists) {
          logger.info(`Trello card deleted: ${cardId}`);
          await this.database.removeMapping(cardId);
          this.lastPolledCards.delete(cardId);
        }
      }

      // Check for card actions (comments) with better error handling
      await this.checkBoardActions();
    } catch (error) {
      if (error.message.includes('401')) {
        logger.warn('Trello API authentication issue - retrying next poll cycle');
      } else {
        logger.error('Error checking for Trello updates:', error);
      }
    }
  }

  async checkBoardActions() {
    try {
      const actions = await this.makeRequest('GET', `/boards/${this.config.trello.boardId}/actions?filter=commentCard&limit=20`);

      for (const action of actions) {
        if (this.database.isActionProcessed(action.id)) {
          continue;
        }

        const mapping = this.database.getMappingByTrelloId(action.data.card.id);
        if (!mapping) {
          continue;
        }

        // Only sync comments that happened after bot started
        const actionDate = new Date(action.date);
        if (actionDate < this.startTime) {
          await this.database.addProcessedAction(action.id); // Mark as processed but don't sync
          continue;
        }

        logger.info(`New Trello comment on card ${action.data.card.name}`);
        
        if (this.syncManager) {
          const comment = this.formatTrelloCommentForDiscord(action);
          await this.syncManager.addMessageToDiscordThread(mapping.discordThreadId, comment);
          await this.database.addProcessedAction(action.id);
        }
      }
    } catch (error) {
      if (error.message.includes('401')) {
        logger.warn('Trello API authentication issue during action check');
      } else {
        logger.error('Error checking board actions:', error);
      }
    }
  }

  formatTrelloCommentForDiscord(action) {
    let message = `**${action.memberCreator.fullName}**: ${action.data.text}`;
    
    // Check for attachments in the comment (URLs)
    const urlRegex = /(https?:\/\/[^\s]+)/g;
    const urls = action.data.text.match(urlRegex);
    
    if (urls && urls.length > 0) {
      message += '\n\n**Links:**';
      urls.forEach(url => {
        message += `\n- ${url}`;
      });
    }

    return message;
  }

  async createCard(name, description = '', listId = null) {
    try {
      const card = await this.makeRequest('POST', '/cards', {
        name,
        desc: description,
        idList: listId || this.config.trello.listId,
        idBoard: this.config.trello.boardId
      });

      logger.info(`Created Trello card: ${card.name} (${card.id})`);
      
      // Add to tracking immediately
      this.lastPolledCards.set(card.id, {
        name: card.name,
        desc: card.desc,
        closed: card.closed,
        dateLastActivity: card.dateLastActivity
      });
      
      return card;
    } catch (error) {
      logger.error('Error creating Trello card:', error);
      return null;
    }
  }

  async updateCard(cardId, updates) {
    try {
      const card = await this.makeRequest('PUT', `/cards/${cardId}`, updates);
      logger.info(`Updated Trello card: ${card.name}`);
      
      // Update tracking
      if (this.lastPolledCards.has(cardId)) {
        this.lastPolledCards.set(cardId, {
          name: card.name,
          desc: card.desc,
          closed: card.closed,
          dateLastActivity: card.dateLastActivity
        });
      }
      
      return card;
    } catch (error) {
      logger.error('Error updating Trello card:', error);
      return null;
    }
  }

  async addComment(cardId, text) {
    try {
      const comment = await this.makeRequest('POST', `/cards/${cardId}/actions/comments`, {
        text
      });
      logger.info(`Added comment to Trello card ${cardId}`);
      return comment;
    } catch (error) {
      logger.error('Error adding comment to Trello card:', error);
      return null;
    }
  }

  async archiveCard(cardId) {
    try {
      const card = await this.makeRequest('PUT', `/cards/${cardId}`, {
        closed: true
      });
      logger.info(`Archived Trello card: ${card.name}`);
      
      // Update tracking
      if (this.lastPolledCards.has(cardId)) {
        const state = this.lastPolledCards.get(cardId);
        state.closed = true;
        this.lastPolledCards.set(cardId, state);
      }
      
      return card;
    } catch (error) {
      logger.error('Error archiving Trello card:', error);
      return null;
    }
  }

  async getCard(cardId) {
    try {
      const card = await this.makeRequest('GET', `/cards/${cardId}`);
      return card;
    } catch (error) {
      logger.error('Error fetching Trello card:', error);
      return null;
    }
  }

  async getCardActions(cardId, filter = 'all') {
    try {
      const actions = await this.makeRequest('GET', `/cards/${cardId}/actions?filter=${filter}`);
      return actions;
    } catch (error) {
      logger.error('Error fetching card actions:', error);
      return [];
    }
  }

  async handleWebhook(body) {
    try {
      const { action } = body;
      
      if (!action) {
        return;
      }

      logger.debug(`Received Trello webhook: ${action.type}`);

      switch (action.type) {
        case 'createCard':
          await this.handleCardCreated(action.data.card);
          break;
        case 'updateCard':
          await this.handleCardUpdated(action.data.card);
          break;
        case 'commentCard':
          await this.handleCommentAdded(action);
          break;
        case 'deleteCard':
          await this.handleCardDeleted(action.data.card);
          break;
      }
    } catch (error) {
      logger.error('Error handling Trello webhook:', error);
    }
  }

  async handleCardCreated(card) {
    const mapping = this.database.getMappingByTrelloId(card.id);
    if (!mapping && this.syncManager) {
      const fullCard = await this.getCard(card.id);
      await this.syncManager.createDiscordThreadFromTrello(fullCard);
    }
  }

  async handleCardUpdated(card) {
    const mapping = this.database.getMappingByTrelloId(card.id);
    if (mapping && this.syncManager) {
      await this.syncManager.updateDiscordThreadFromTrello(mapping.discordThreadId, {
        name: card.name,
        archived: card.closed
      });
      await this.database.updateLastSynced(card.id, 'trello');
    }
  }

  async handleCommentAdded(action) {
    if (this.database.isActionProcessed(action.id)) {
      return;
    }

    const mapping = this.database.getMappingByTrelloId(action.data.card.id);
    if (mapping && this.syncManager) {
      const comment = this.formatTrelloCommentForDiscord(action);
      await this.syncManager.addMessageToDiscordThread(mapping.discordThreadId, comment);
      await this.database.addProcessedAction(action.id);
    }
  }

  async handleCardDeleted(card) {
    const mapping = this.database.getMappingByTrelloId(card.id);
    if (mapping) {
      await this.database.removeMapping(card.id);
      this.lastPolledCards.delete(card.id);
    }
  }
}

module.exports = TrelloBot;
