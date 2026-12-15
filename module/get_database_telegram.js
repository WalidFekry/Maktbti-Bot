import fs from 'fs-extra';
import path from 'path';

const READ_CHUNK_SIZE = 200;
let cachedAllUsers = null;
let cachedAt = 0;

/**
 * هذه الدالة تسترجع قاعدة بيانات تيليجرام بناءً على النوع المحدد بشكل غير متزامن
 * دون حجب Event Loop، مع الحفاظ على كافة حقول التفضيلات والإحصائيات للمستخدمين.
 * @param {"all"|"private"|"group"|"supergroup"|"channel"} type
 * @param {{ maxAgeMs?: number }} [options]
 * @returns {Promise<Array<object>>}
 */
export default async function get_database_telegram(type, options = {}) {
    const maxAgeMs = Number(options?.maxAgeMs || 0);
    const now = Date.now();

    if (maxAgeMs > 0 && cachedAllUsers && now - cachedAt < maxAgeMs) {
        return type === 'all'
            ? cachedAllUsers
            : cachedAllUsers.filter((u) => u?.type === type);
    }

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
    cachedAt = Date.now();

    return type === 'all'
        ? allUsers
        : allUsers.filter((u) => u?.type === type);
}