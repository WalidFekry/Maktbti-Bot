import fs from 'fs-extra';
import path from 'path';

const __dirname = path.resolve();

export function getChatDbPath(chatId) {
    if (chatId === undefined || chatId === null || !/^-?\d+$/.test(String(chatId))) return null;
    return path.join(__dirname, `./database/${chatId}.json`);
}

export function readChatRecord(chatId) {
    const dbPath = getChatDbPath(chatId);
    if (!dbPath || !fs.existsSync(dbPath)) return null;
    try {
        return fs.readJsonSync(dbPath);
    } catch {
        return null;
    }
}

export function updateChatRecord(chatId, updater) {
    const dbPath = getChatDbPath(chatId);
    if (!dbPath || !fs.existsSync(dbPath)) return null;
    const data = fs.readJsonSync(dbPath);
    updater(data);
    fs.writeJsonSync(dbPath, data, { spaces: '\t' });
    return data;
}

/**
 * Returns the custom channel/user signature if configured, otherwise the default Telegram display name.
 * @param {object} ctx
 * @returns {string}
 */
export function getEffectiveFooterName(ctx) {
    const record = readChatRecord(ctx?.chat?.id);
    if (record?.customSignature) return record.customSignature;
    return ctx?.chat?.username
        ? `@${ctx.chat.username}`
        : ctx?.chat?.first_name ?? ctx?.chat?.last_name ?? ctx?.chat?.title ?? '';
}
