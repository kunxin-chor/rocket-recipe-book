const { MongoClient, ServerApiVersion } = require('mongodb');

let client = null;
let dbInstance = null;

async function connectToMongoDB(uri, dbName) {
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
  dbInstance = client.db(dbName);
  
  return client;
}

function getDb() {
    return dbInstance;
}

module.exports = { connectToMongoDB , getDb };
