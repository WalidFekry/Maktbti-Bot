import fs from 'fs-extra';
import path from 'path';

const READ_CHUNK_SIZE = 100;
let cachedAllUsers = null;
let cachedStats = { total: 0, supergroup: 0, channel: 0 };
let cachedAt = 0;
let inFlightRead = null;

function computeStats(users) {
    let supergroup = 0;
    let channel = 0;
    for (const u of users) {
        if (u?.type === 'supergroup') supergroup += 1;
        else if (u?.type === 'channel') channel += 1;
    }
    return { total: users.length, supergroup, channel };
}

async function scanDatabaseFromDisk() {
    const __dirname = path.resolve();
    const databasePath = path.join(__dirname, './database');
    let databaseFiles = [];
    try {
        databaseFiles = await fs.promises.readdir(databasePath);
    } catch (err) {
        console.warn('Failed to read database directory:', err.message);
        return [];
    }

    const jsonFiles = databaseFiles.filter((file) => file.endsWith('.json') && !file.startsWith('_'));
    const allUsers = [];

    for (let i = 0; i < jsonFiles.length; i += READ_CHUNK_SIZE) {
        const chunk = jsonFiles.slice(i, i + READ_CHUNK_SIZE);
        const records = await Promise.all(
            chunk.map(async (file) => {
                try {
                    const raw = await fs.promises.readFile(path.join(databasePath, file), 'utf8');
                    const chatJson = JSON.parse(raw);
                    if (chatJson && chatJson.id !== undefined) {
                        return chatJson;
                    }
                } catch (err) {
                    console.warn(`Failed to read database file ${file}:`, err.message);
                }
                return null;
            })
        );

        for (const rec of records) {
            if (rec) allUsers.push(rec);
        }
    }

    cachedAllUsers = allUsers;
    cachedStats = computeStats(allUsers);
    cachedAt = Date.now();
    return allUsers;
}

/**
 * هذه الدالة تسترجع قاعدة بيانات تيليجرام بناءً على النوع المحدد بشكل غير متزامن
 * دون حجب Event Loop، مع مشاركة القراءة الجارية لتجنب تكرار مسح القرص وتخفيف الضغط على المعالج والذاكرة.
 * @param {"all"|"private"|"group"|"supergroup"|"channel"} type
 * @param {{ maxAgeMs?: number }} [options]
 * @returns {Promise<Array<object>>}
 */
export default async function get_database_telegram(type, options = {}) {
    const maxAgeMs = Number(options?.maxAgeMs || 0);
    const now = Date.now();

    let allUsers;
    if (maxAgeMs > 0 && cachedAllUsers && now - cachedAt < maxAgeMs) {
        allUsers = cachedAllUsers;
    } else {
        if (!inFlightRead) {
            inFlightRead = scanDatabaseFromDisk().finally(() => {
                inFlightRead = null;
            });
        }
        allUsers = await inFlightRead;
    }

    return type === 'all'
        ? allUsers
        : allUsers.filter((u) => u?.type === type);
}

/**
 * Returns cached counts of total chats, supergroups, and channels from a single shared scan.
 * @param {number} [maxAgeMs=300000]
 * @returns {Promise<{ total: number, supergroup: number, channel: number }>}
 */
export function invalidateDatabaseCache() {
    cachedAllUsers = null;
    cachedAt = 0;
}

export async function getDatabaseStats(maxAgeMs = 5 * 60 * 1000) {
    const now = Date.now();
    if (maxAgeMs > 0 && cachedAllUsers && now - cachedAt < maxAgeMs) {
        return cachedStats;
    }
    const allUsers = await get_database_telegram('all', { maxAgeMs });
    return cachedStats.total === allUsers.length ? cachedStats : computeStats(allUsers);
}
