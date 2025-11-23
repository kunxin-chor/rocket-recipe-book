const express = require('express');
const router = express.Router();
const { getDb } = require('../db');
const { ObjectId } = require("mongodb");
const { verifyToken } = require('../middlewares');
const { ai, MODEL } = require('../gemini');

/**
 * POST /recipes
 *
 * Expects request body in the following format:
 * {
 *   name: string,                     // Recipe name
 *   cooking_duration: string,         // e.g. '45 minutes'
 *   difficulty: string,               // e.g. 'Beginner', 'Intermediate', 'Advanced'
 *   cuisine: string,                  // Cuisine ID (as string, ObjectId hex)
 *   tags: string[],                   // Array of tag IDs (as strings, ObjectId hex)
 *   ingredients: string[],            // Array of ingredient strings
 *   image_url: string,                // (optional) Image URL
 *   description: string,              // (optional) Description
 *   steps: string[]                   // (optional) Array of step strings
 * }
 *
 * Example:
 * {
 *   "name": "Spaghetti Bolognese",
 *   "cooking_duration": "45 minutes",
 *   "difficulty": "Beginner",
 *   "cuisine": "60f6a7e7c5d2f2a9a0c1e1a7",
 *   "tags": ["60f6a7e7c5d2f2a9a0c1e1b2", "60f6a7e7c5d2f2a9a0c1e1b3"],
 *   "ingredients": ["spaghetti", "beef", "tomato sauce"],
 *   "image_url": "https://example.com/spaghetti.jpg",
 *   "description": "A simple and delicious recipe for spaghetti bolognese.",
 *   "steps": ["Boil water", "Cook pasta", "Mix sauce"]
 * }
 */
router.post('/', verifyToken, async (req, res) => {
    try {
        const { name, cooking_duration, difficulty, cuisine, tags, ingredients, image_url, description, steps } = req.body;

        // Validation
        if (!name || !cooking_duration || !difficulty || !cuisine || !tags || !ingredients) {
            return res.status(400).json({ message: 'Missing required fields' });
        }

        const db = getDb();
        // Look up cuisine object
        const cuisineObj = cuisine ? await db.collection('cuisine').findOne({ _id: new ObjectId(cuisine) }) : null;
        if (!cuisineObj) {
            return res.status(400).json({ message: 'Invalid cuisine ID' });
        }
        // Look up tag objects
        let tagObjs = [];
        if (Array.isArray(tags)) {
            tagObjs = await db.collection('tags').find({ _id: { $in: tags.map(id => new ObjectId(id)) } }).toArray();
            if (tagObjs.length !== tags.length) {
                return res.status(400).json({ message: 'One or more tag IDs are invalid' });
            }
        }
        const newRecipe = {
            name,
            cooking_duration,
            difficulty,
            cuisine: { _id: cuisineObj._id, name: cuisineObj.name },
            tags: tagObjs.map(tag => ({ _id: tag._id, name: tag.name })),
            ingredients,
            user_id: req.user._id,
            image_url,
            description,
            steps
        };
        const result = await db.collection('recipes').insertOne(newRecipe);
        res.status(201).json(result);
    } catch (error) {
        res.status(500).json({ message: 'Error adding new recipe', error: error.message });
    }
});

// Get all recipes
router.get('/', async (req, res) => {
    try {
        const db = getDb();

        const recipes = await db.collection('recipes').find({}).toArray();

        // Get all tags and cuisines
        const tags = await db.collection('tags').find({}).toArray();
        const cuisines = await db.collection('cuisine').find({}).toArray();

        const tagMap = new Map(tags.map(tag => [tag._id.toString(), tag]));
        const cuisineMap = new Map(cuisines.map(cuisine => [cuisine._id.toString(), cuisine]));

        recipes.forEach(recipe => {
            // Populate tags as array of {_id, name}
            recipe.tags = Array.isArray(recipe.tags) ? recipe.tags.map(tagId => tagMap.get(tagId.toString()) || tagId) : [];
            // Populate cuisine as {_id, name}
            recipe.cuisine = recipe.cuisine && cuisineMap.get(recipe.cuisine.toString()) ? cuisineMap.get(recipe.cuisine.toString()) : recipe.cuisine;
        });

        res.json(recipes);
    } catch (error) {
        res.status(500).json({ message: 'Error fetching recipes', error: error.message });
    }
});

// Get a single recipe by ID
router.get('/:id', async (req, res) => {
    try {
       
        // test if valid ObjectId
        if (!ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid ID' });
        }
        const id = new ObjectId(req.params.id);

        const db = getDb();
        const recipe = await db.collection('recipes').findOne({ _id: id });

        if (!recipe) {
            return res.status(404).json({ message: 'Recipe not found' });
        }

        // Ensure tags are returned as full objects
        const tags = await db.collection('tags').find({}).toArray();
        const tagMap = new Map(tags.map(tag => [tag._id.toString(), tag]));
        if (Array.isArray(recipe.tags)) {
            recipe.tags = recipe.tags.map(tag => {
                // If tag is already an object with name, keep it; else, look up
                if (typeof tag === 'object' && tag.name) return tag;
                const found = tagMap.get((tag._id || tag).toString());
                return found ? { _id: found._id, name: found.name } : tag;
            });
        }

        res.json(recipe);
    } catch (error) {
        res.status(500).json({ message: 'Error fetching recipe', error: error.message });
        console.log(error)
    }
});

router.put('/:id', verifyToken, async (req, res) => {
    try {
        // test if valid ObjectId
        if (!ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid ID' });
        }
        const db = getDb();
        const id = new ObjectId(req.params.id);
        const { name, cooking_duration, difficulty, cuisine, tags, ingredients, image_url, description, steps } = req.body;

        // Validation
        if (!name || !Array.isArray(ingredients) || ingredients.length === 0 || !cuisine || !tags) {
            return res.status(400).json({ message: 'Name, cuisine, tags, and ingredients are required, and ingredients should be a non-empty array.' });
        }
        // Look up cuisine object
        const cuisineObj = cuisine ? await db.collection('cuisine').findOne({ _id: new ObjectId(cuisine) }) : null;
        if (!cuisineObj) {
            return res.status(400).json({ message: 'Invalid cuisine ID' });
        }
        // Look up tag objects
        let tagObjs = [];
        if (Array.isArray(tags)) {
            tagObjs = await db.collection('tags').find({ _id: { $in: tags.map(id => new ObjectId(id)) } }).toArray();
            if (tagObjs.length !== tags.length) {
                return res.status(400).json({ message: 'One or more tag IDs are invalid' });
            }
        }
        const updateData = {
            name,
            cooking_duration,
            difficulty,
            cuisine: { _id: cuisineObj._id, name: cuisineObj.name },
            tags: tagObjs.map(tag => ({ _id: tag._id, name: tag.name })),
            ingredients,
            image_url,
            description,
            steps
        };
        const result = await db.collection('recipes').updateOne(
            { _id: id },
            { $set: updateData }
        );

        if (result.modifiedCount === 0) {
            return res.status(404).json({ message: 'No recipe found with this ID, or no new data provided' });
        }

        res.json({ message: 'Recipe updated successfully' });
    } catch (error) {
        res.status(500).json({ message: 'Error updating recipe', error: error.message });
    }
});

router.delete('/:id', verifyToken, async (req, res) => {
    try {
        // test if valid ObjectId
        if (!ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid ID' });
        }
        const db = getDb();
        const id = new ObjectId(req.params.id);
        const result = await db.collection('recipes').deleteOne({ _id: id });
        if (result.deletedCount === 0) {
            return res.status(404).json({ message: 'No recipe found with this ID' });
        }
        res.json({ message: 'Recipe deleted successfully' });
    } catch (error) {
        res.status(500).json({ message: 'Error deleting recipe', error: error.message });
    }
});

router.get("/ai/recipe-search", async function (req, res) {
    try {
        const q = req.query.q;

        if (!q) {
            return res.status(400).json({
                error: "Please provide a query (?q=...)"
            });
        }

        const db = getDb();

        // ====================================================
        // STEP 1: Generate embedding for user's query
        // ====================================================
        const EMBEDDING_MODEL = 'gemini-embedding-001';
        let queryEmbedding;
        try {
            const embeddingResult = await ai.models.embedContent({
                model: EMBEDDING_MODEL,
                contents: q
            });
            // Extract the values array from the embedding result
            console.log(embeddingResult.embeddings[0].values)
            queryEmbedding = embeddingResult.embeddings[0].values;
        } catch (error) {
            console.error("Error generating query embedding:", error);
            return res.status(500).json({ error: "Failed to generate query embedding" });
        }

        // ====================================================
        // STEP 2: Use $vectorSearch to find relevant cuisines and tags
        // ====================================================
        const [relevantCuisines, relevantTags, difficultyValues] = await Promise.all([
            db.collection("cuisine").aggregate([
                {
                    $vectorSearch: {
                        index: "cuisine_vector_index",
                        path: "embedding.values",
                        queryVector: queryEmbedding,
                        numCandidates: 20,
                        limit: 5
                    }
                },
                { $project: { name: 1, score: { $meta: "vectorSearchScore" } } }
            ]).toArray(),
            db.collection("tags").aggregate([
                {
                    $vectorSearch: {
                        index: "tag_vector_index",
                        path: "embedding.values",
                        queryVector: queryEmbedding,
                        numCandidates: 30,
                        limit: 8
                    }
                },
                { $project: { name: 1, score: { $meta: "vectorSearchScore" } } }
            ]).toArray(),
            db.collection("recipes").distinct("difficulty")
        ]);
        console.log("relevantCuisines:", relevantCuisines);
        console.log("relevantTags:", relevantTags);
        console.log("difficultyValues:", difficultyValues);
        const cuisineNames = relevantCuisines.map(c => c.name).filter(Boolean);
        const tagNames = relevantTags.map(t => t.name).filter(Boolean);
        const difficulties = (difficultyValues || []).filter(Boolean);

        // ====================================================
        // STEP 3: Build AI prompt with vector-search-filtered options
        // ====================================================
        const prompt = `
You are a data-extraction assistant.
Convert the user's food description into a structured MongoDB search object.

Based on semantic similarity to the user's query, here are the MOST RELEVANT options from the database:
- Most relevant cuisines: [${cuisineNames.join(", ")}]
- Most relevant tags: [${tagNames.join(", ")}]
- Available difficulties: [${difficulties.join(", ")}]

These cuisines and tags were pre-selected using vector similarity search, so they are already highly relevant to the user's query.
You MUST actively reason over these lists when deciding what to output.
When the user mentions a broad region or category (for example, "Asian food" or "Western food"), you must:
- Look at the relevant cuisines and pick one or more specific cuisines that belong to that region (e.g. Japanese, Chinese, Thai, Indian, Korean for "Asian" if they are present in the list).
- Optionally also include the region word itself (e.g. "Asian") in tags or descriptionKeywords if it is helpful.
- Prefer recall: it is better to include several plausible cuisines/tags from the lists than to omit a reasonable match.

For example, if the user says "I want Asian food", you could output:
{
  "cuisine": "Japanese",
  "tags": ["Asian", "Sushi"],
  "ingredients": [...],
  "nameKeywords": [...],
  "descriptionKeywords": [...],
  "cookingTime": [...]
}
or
{
  "cuisine": ["Chinese", "Thai"],
  "tags": ["Asian", "Noodle"],
  "ingredients": [...],
  "nameKeywords": [...],
  "descriptionKeywords": [...],
  "cookingTime": [...]
}

Follow this JSON Schema exactly:

{
  "type": "object",
  "properties": {
    "cuisine": { "type": ["string", "null"] },
    "tags": { "type": "array", "items": { "type": "string" } },
    "ingredients": { "type": "array", "items": { "type": "string" } },
    "nameKeywords": { "type": "array", "items": { "type": "string" } },
    "descriptionKeywords": { "type": "array", "items": { "type": "string" } },
    "cookingTime": { "type": ["string", "null"] }
  },
  "required": [
    "cuisine",
    "tags",
    "ingredients",
    "nameKeywords",
    "descriptionKeywords",
    "cookingTime"
  ]
}

Rules:
- All fields must be present.
- Use null for missing cuisine or cookingTime.
- Use empty arrays when nothing is detected.
- "tags" must be tag NAMES (not ObjectIds).
- You MUST output a single JSON object only.
- Do NOT include any explanations, comments, or surrounding text.
- Do NOT wrap the JSON in code fences or backticks.

User query: "${q}"
`;


        const aiResponse = await ai.models.generateContent({
            model: MODEL,
            contents: prompt,
            responseMimeType: "application/json"
        });  

        let text = aiResponse.text;
        console.log(text);
        // remove code fences, if any
        text = text.replace(/```json/g, "").replace(/```/g, "");      

        let search;
        try {
            search = JSON.parse(text);
        } catch (e) {
            console.error("AI returned invalid JSON:", text);
            return res.status(500).json({ error: "AI returned invalid JSON" });
        }

        // =========================================
        // Convert tag NAMES → ObjectIds
        // (tags collection stores tag labels)
        // =========================================
        let tagIds = [];
        if (search.tags?.length > 0) {
            const tagDocs = await db.collection("tags")
                .find({
                    name: { $in: search.tags.map(t => new RegExp(`^${t}$`, "i")) }
                })
                .toArray();

            tagIds = tagDocs.map(t => t._id);
        }

        // =========================================
        // APPLY AI FILTERS (LENIENT, VIA $or)
        // =========================================

        // Helper to normalize a value that may be a string or array of strings
        const toStringArray = (value) => {
            if (!value) return [];
            return Array.isArray(value) ? value.filter(Boolean) : [value].filter(Boolean);
        };

        // Helper to build a regex alternation pattern from a string or array of strings
        const toRegexPattern = (value) => {
            const arr = toStringArray(value);
            return arr.length > 0 ? arr.join("|") : "";
        };

        // Helper to build an array of case-insensitive regexes from a string or array of strings
        const toRegexArray = (value) => {
            const arr = toStringArray(value);
            return arr.map((v) => new RegExp(v, "i"));
        };

        const aiFilters = [];

        // Cuisine (handle string or array of cuisines) - array membership, no regex
        if (search.cuisine) {
            const cuisinesArray = toStringArray(search.cuisine);

            if (cuisinesArray.length > 0) {
                aiFilters.push({
                    "cuisine.name": {
                        $in: cuisinesArray
                    }
                });
            }
        }

        // Tag name filtering - any matching tag in recipe.tags
        if (search.tags?.length > 0 && tagIds.length > 0) {
            aiFilters.push({
                "tags._id": { $in: tagIds }
            });
        }

        // Ingredients (single string or array of strings) - array membership, no regex
        if (search.ingredients) {
            const ingredientsArray = toStringArray(search.ingredients);

            if (ingredientsArray.length > 0) {
                aiFilters.push({
                    ingredients: {
                        $in: ingredientsArray
                    }
                });
            }
        }

        // Name keywords (single string or array)
        if (search.nameKeywords) {
            const pattern = toRegexPattern(search.nameKeywords);

            if (pattern) {
                aiFilters.push({
                    name: { $regex: pattern, $options: "i" }
                });
            }
        }

        // Description keywords (single string or array)
        if (search.descriptionKeywords) {
            const pattern = toRegexPattern(search.descriptionKeywords);

            if (pattern) {
                aiFilters.push({
                    description: { $regex: pattern, $options: "i" }
                });
            }
        }

        // Cooking time (single string or array)
        if (search.cookingTime) {
            const pattern = toRegexPattern(search.cookingTime);

            if (pattern) {
                aiFilters.push({
                    cooking_duration: {
                        $regex: pattern,
                        $options: "i" }
                });
            }
        }

        // Combine all AI filters into a single, lenient $or query
        const query = aiFilters.length > 0 ? { $or: aiFilters } : {};

        // =========================================
        // RUN THE QUERY USING find()
        // =========================================
        const docs = await db.collection("recipes")
            .find(query)
            .sort({ name: 1 })
            .toArray();

        res.json({
            vectorSearchResults: {
                cuisines: relevantCuisines,
                tags: relevantTags
            },
            queryAnalyzed: search,
            results: docs
        });

    } catch (err) {
        console.error("AI search error:", err);
        res.status(500).json({
            error: "Server error performing AI search"
        });
    }
});


module.exports = router;
