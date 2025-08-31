require('dotenv').config();
const fs = require('fs');
const Database = require('./src/utils/database');

async function cleanup() {
  console.log('🧹 Cleaning up duplicate cards and resetting bot state...\n');
  
  try {
    // Remove sync database to start fresh
    if (fs.existsSync('./sync_mappings.json')) {
      fs.unlinkSync('./sync_mappings.json');
      console.log('✅ Removed sync mappings database');
    }
    
    // Remove log files
    if (fs.existsSync('./error.log')) {
      fs.unlinkSync('./error.log');
      console.log('✅ Removed error.log');
    }
    
    if (fs.existsSync('./combined.log')) {
      fs.unlinkSync('./combined.log');
      console.log('✅ Removed combined.log');
    }
    
    console.log('\n🚀 Ready to restart bot!');
    console.log('Next steps:');
    console.log('1. Manually delete duplicate cards from Trello');
    console.log('2. Run: node index.js');
    console.log('3. Only create NEW cards/threads after bot starts');
    
  } catch (error) {
    console.error('Error during cleanup:', error);
  }
}

cleanup();
