import fs from 'fs-extra';
import path from 'path';

/**
 * هذه الدالة تسترجع قاعدة بيانات تيليجرام بناءً على النوع المحدد
 * @param {"all"|"private"|"group"|"supergroup"|"channel"} type 
 * @returns 
 */

export default async function get_database_telegram(type) {
    const __dirname = path.resolve();
    const databasePath = path.join(__dirname, './database');
    const databaseFiles = fs.readdirSync(databasePath);
    const result = [];

    for (const file of databaseFiles) {
        if (!file.endsWith('.json') || file.startsWith('_')) continue;
        try {
            const chatJson = fs.readJsonSync(path.join(databasePath, file));
            if (chatJson?.type === type || type === 'all') {
                result.push({
                    id: chatJson?.id,
                    username: chatJson?.username,
                    name: chatJson?.name,
                    type: chatJson?.type,
                    status: chatJson?.status,
                    evenPost: chatJson?.evenPost,
                    subscriptions: chatJson?.subscriptions,
                    frequency: chatJson?.frequency,
                    khatma: chatJson?.khatma,
                    permissions: chatJson?.permissions
                });
            }
        } catch (err) {
            console.warn(`Failed to read database file ${file}:`, err.message);
        }
    }

    return result;
}