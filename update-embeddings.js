require('dotenv').config();
const { connectToMongoDB, getDb } = require('./db');
const { ai } = require('./gemini');

const MONGO_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017';
const MONGO_DB = process.env.MONGO_DB;
const EMBEDDING_MODEL = 'gemini-embedding-001';

if (!MONGO_DB) {
    console.error("Please set MONGO_DB in your .env file");
    process.exit(1);
}

async function getEmbedding(text) {
    try {
        const result = await ai.models.embedContent({
            model: EMBEDDING_MODEL,
            contents: text
        });
        return result.embeddings;
    } catch (error) {
        console.error(`Error generating embedding for text: "${text}"`, error.message);
        return null;
    }
}

async function updateCollectionEmbeddings(collectionName, fieldName = 'name') {
    const db = getDb();
    const collection = db.collection(collectionName);
    const cursor = collection.find({});
    const total = await collection.countDocuments();

    console.log(`Processing ${collectionName} (${total} documents)...`);

    let count = 0;
    for await (const doc of cursor) {
        const text = doc[fieldName];
        if (!text) {
            console.warn(`Document ${doc._id} has no ${fieldName}, skipping.`);
            continue;
        }

        const embedding = await getEmbedding(text);
        if (embedding) {
            await collection.updateOne(
                { _id: doc._id },
                { $set: { embedding: embedding } }
            );
            process.stdout.write('.');
        }
        count++;
    }
    console.log(`\nFinished updating ${collectionName}.`);
}

async function main() {
    let client;
    try {
        client = await connectToMongoDB(MONGO_URI, MONGO_DB);
        
        await updateCollectionEmbeddings('cuisine', 'name');
        await updateCollectionEmbeddings('tags', 'name');

        console.log('All embeddings updated successfully.');
    } catch (error) {
        console.error('Script failed:', error);
        process.exit(1);
    } finally {
        if (client) {
            await client.close();
            console.log('Disconnected from MongoDB.');
        }
        process.exit(0);
    }
}

main();
