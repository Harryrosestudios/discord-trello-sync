require('dotenv').config();
const fetch = require('node-fetch');

async function getTrelloIds() {
  const apiKey = process.env.TRELLO_API_KEY;
  const apiToken = process.env.TRELLO_API_TOKEN;
  
  if (!apiKey || !apiToken) {
    console.log('Please set TRELLO_API_KEY and TRELLO_API_TOKEN in your .env file first');
    return;
  }

  try {
    console.log('Fetching your Trello boards...\n');
    
    // Get all boards
    const boardsResponse = await fetch(`https://api.trello.com/1/members/me/boards?key=${apiKey}&token=${apiToken}`);
    const boards = await boardsResponse.json();
    
    console.log('📋 Your Trello Boards:');
    console.log('='.repeat(50));
    
    for (const board of boards) {
      console.log(`Name: ${board.name}`);
      console.log(`Board ID: ${board.id}`);
      console.log(`URL: ${board.url}`);
      
      // Get lists for this board
      const listsResponse = await fetch(`https://api.trello.com/1/boards/${board.id}/lists?key=${apiKey}&token=${apiToken}`);
      const lists = await listsResponse.json();
      
      console.log('\n📝 Lists in this board:');
      for (const list of lists) {
        console.log(`  - ${list.name} (ID: ${list.id})`);
      }
      
      console.log('\n' + '-'.repeat(50) + '\n');
    }
    
    console.log('💡 Copy the Board ID and List ID you want to use into config.json');
    
  } catch (error) {
    console.error('Error fetching Trello data:', error.message);
    console.log('\nMake sure your API credentials are correct in the .env file');
  }
}

getTrelloIds();
