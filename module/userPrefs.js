import fs from 'fs-extra';
import path from 'path';

const __dirname = path.resolve();
export const DEFAULT_USER_NAME = 'مستخدم مكتبتي';

export function cleanNameValue(val) {
    if (typeof val !== 'string') return '';
    return val
        .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\u2800\u3164\uFEFF\u00AD]/g, '')
        .trim();
}

/**
 * Resolves a clean, visible display name from a Telegram context or user/chat object.
 * Falls back to "مستخدم مكتبتي" when neither a visible name nor username exists.
 * @param {object} ctxOrUser
 * @param {{ preferUsername?: boolean, fallback?: string }} [options]
 * @returns {string}
 */
export function getDisplayName(ctxOrUser, { preferUsername = false, fallback = DEFAULT_USER_NAME } = {}) {
    const chat = ctxOrUser?.chat;
    const from = ctxOrUser?.from;
    const direct = !chat && !from ? ctxOrUser : null;

    const rawUsername = cleanNameValue(chat?.username || from?.username || direct?.username);
    const rawName =
        cleanNameValue(chat?.first_name) ||
        cleanNameValue(from?.first_name) ||
        cleanNameValue(direct?.first_name) ||
        cleanNameValue(chat?.last_name) ||
        cleanNameValue(from?.last_name) ||
        cleanNameValue(direct?.last_name) ||
        cleanNameValue(chat?.title) ||
        cleanNameValue(direct?.title);

    if (preferUsername) {
        if (rawUsername) return `@${rawUsername}`;
        if (rawName) return rawName;
        return fallback;
    }

    if (rawName) return rawName;
    if (rawUsername) return `@${rawUsername}`;
    return fallback;
}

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
 * Returns the custom channel/user signature if configured, otherwise the user's @username/name
 * or "مستخدم مكتبتي" if the account has no visible name or username.
 * @param {object} ctx
 * @returns {string}
 */
export function getEffectiveFooterName(ctx) {
    const record = readChatRecord(ctx?.chat?.id);
    const customSig = cleanNameValue(record?.customSignature);
    if (customSig) return customSig;
    return getDisplayName(ctx, { preferUsername: true, fallback: DEFAULT_USER_NAME });
}
