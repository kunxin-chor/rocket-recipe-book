const { MongoClient, ServerApiVersion } = require('mongodb');
require('dotenv').config();

let client = null;

const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017';

async function connectToMongoDB() {
  if (client) {
    return client;
  }

  client = new MongoClient(uri, {
    serverApi: {
      version: ServerApiVersion.v1,
      strict: false,
      deprecationErrors: true,
    },
  });

  await client.connect();
  console.log('Connected to MongoDB');
  
  return client;
}

function getDb() {
    return client.db(process.env.MONGO_DB);
}

module.exports = { connectToMongoDB , getDb };
