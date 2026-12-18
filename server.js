
const express = require('express');
const axios = require('axios');
const cors = require('cors');
const dotenv = require('dotenv');
const path = require('path');

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

const BIN_ID = process.env.JSONBIN_BIN_ID;
const ACCESS_KEY = process.env.JSONBIN_ACCESS_KEY;

if (!BIN_ID || !ACCESS_KEY) {
    throw new Error('Missing JSONBin environment variables');
}

// JSONBin API Base URL
const JSONBIN_API_BASE_URL = 
    `https://api.jsonbin.io/v3/b/${BIN_ID}`;

// JSONBin API Headers
const headers = {
    'Content-Type': 'application/json',
    'X-Access-Key': ACCESS_KEY
};

app.use(cors());
app.use(express.json());

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/favicon.ico', (req, res) => {
    res.sendFile(path.join(__dirname, 'favicon.ico'));
});

// Get all data from JSONBin
async function getBinData() {
    const response = await axios.get(
        `${JSONBIN_API_BASE_URL}/latest`,
        { headers }
    );

    return response.data.record;
}

// Update JSONBin data
async function updateBinData(data) {
    const response = await axios.put(
        JSONBIN_API_BASE_URL,
        data,
        { headers }
    );

    return response.data.record;
}

// Sequential writes to avoid simultaneous updates
let writeQueue = Promise.resolve();

function queueWrite(action) {
    const result = writeQueue.then(action);
    writeQueue = result.catch(() => {});
    return result;
}

// Check whether a value is a JSON object
function isObject(value) {
    return value !== null &&
        typeof value === 'object' &&
        !Array.isArray(value);
}

// Merge nested objects and append arrays
function mergeData(current, incoming) {
    if (Array.isArray(current) && Array.isArray(incoming)) {
        return [...current, ...incoming];
    }

    if (isObject(incoming)) {
        const existing = isObject(current) ? current : {};

        const updates = Object.fromEntries(
            Object.entries(incoming).map(([key, value]) => [
                key,
                mergeData(
                    Object.hasOwn(existing, key)
                        ? existing[key]
                        : undefined,
                    value
                )
            ])
        );

        return { ...existing, ...updates };
    }

    return incoming;
}

// Error handler
function handleError(error, res) {
    const status = error.status || 500;

    console.error(
        error.response?.status || status,
        error.message
    );

    res.status(status).json({
        error: error.message
    });
}

// GET: Fetch data from a specific basket
app.get('/:basketName', async (req, res) => {
    const { basketName } = req.params;

    try {
        const data = await getBinData();
        const baskets = data.baskets || {};

        if (!Object.hasOwn(baskets, basketName)) {
            return res.status(404).json({
                error: `Basket ${basketName} not found.`
            });
        }

        res.json(baskets[basketName]);

    } catch (error) {
        handleError(error, res);
    }
});

// POST: Create or replace a specific basket
app.post('/:basketName', async (req, res) => {
    const { basketName } = req.params;
    const newData = req.body;

    try {
        const result = await queueWrite(async () => {
            const data = await getBinData();

            data.baskets = {
                ...data.baskets,
                [basketName]: newData
            };

            await updateBinData(data);

            return newData;
        });

        res.json(result);

    } catch (error) {
        handleError(error, res);
    }
});

// PUT: Update data in a specific basket
app.put('/:basketName', async (req, res) => {
    const { basketName } = req.params;
    const updatedData = req.body;

    try {
        const result = await queueWrite(async () => {
            const data = await getBinData();
            const baskets = data.baskets || {};

            if (!Object.hasOwn(baskets, basketName)) {
                throw Object.assign(
                    new Error(`Basket ${basketName} not found.`),
                    { status: 404 }
                );
            }

            const mergedData = mergeData(
                baskets[basketName],
                updatedData
            );

            data.baskets = {
                ...baskets,
                [basketName]: mergedData
            };

            await updateBinData(data);

            return mergedData;
        });

        res.json(result);

    } catch (error) {
        handleError(error, res);
    }
});

// DELETE: Delete a specific basket
app.delete('/:basketName', async (req, res) => {
    const { basketName } = req.params;

    try {
        await queueWrite(async () => {
            const data = await getBinData();
            const baskets = data.baskets || {};

            if (!Object.hasOwn(baskets, basketName)) {
                throw Object.assign(
                    new Error(`Basket ${basketName} not found.`),
                    { status: 404 }
                );
            }

            delete baskets[basketName];

            data.baskets = baskets;

            await updateBinData(data);
        });

        res.json({
            message: `Basket ${basketName} cleared successfully.`
        });

    } catch (error) {
        handleError(error, res);
    }
});

if (require.main === module) {
    app.listen(PORT, () => {
        console.log(`Server running on port ${PORT}`);
    });
}

module.exports = app;