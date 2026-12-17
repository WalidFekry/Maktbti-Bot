import fs from 'fs-extra';
import path from 'path';
import getBotPermissions from './getBotPermissions.js';
import { getDisplayName } from './userPrefs.js';

// كاش مؤقت (10 دقائق) للقنوات التي لا يملك البوت فيها صلاحية النشر لتجنب استدعاء getChatMember مع كل منشور
const unwritableChannelsCooldown = new Map();
const COOLDOWN_MS = 10 * 60 * 1000;

/**
 * Extracts chat metadata from a Telegraf context and persists it to the database.
 * @param {object} ctx - Telegraf context.
 * @param {object} [client] - Telegraf bot instance.
 * @param {object} [extra] - Additional fields (e.g. EditPermissions, status, evenPost).
 */
export async function saveChatFromCtx(ctx, client, extra = {}) {
    if (ctx?.chat?.type === 'private' && ctx?.from?.is_bot) {
        return;
    }
    await database_telegram({
        id: ctx?.chat?.id,
        username: ctx?.chat?.username,
        name: getDisplayName(ctx),
        type: ctx?.chat?.type,
        message_id: ctx?.message?.message_id,
        ...extra,
    }, client);
}

/**
 * Safely deletes a chat's JSON file from database/ when the user deactivated, blocked, or kicked the bot.
 * @param {string|number} chatId
 * @returns {boolean} True if a file was removed.
 */
export function removeDeadChat(chatId) {
    if (chatId === undefined || chatId === null || !/^-?\d+$/.test(String(chatId))) {
        return false;
    }
    const dbPath = path.join(path.resolve(), `./database/${chatId}.json`);
    if (fs.existsSync(dbPath)) {
        fs.removeSync(dbPath);
        return true;
    }
    return false;
}

export default async function database_telegram(options, client) {
    if (options?.id === undefined || options?.id === null || !/^-?\d+$/.test(String(options.id))) {
        return;
    }

    const idKey = String(options.id);
    if (options?.EditPermissions) {
        unwritableChannelsCooldown.delete(idKey);
    } else if (options?.type === 'channel') {
        const blockedUntil = unwritableChannelsCooldown.get(idKey);
        if (blockedUntil && Date.now() < blockedUntil) {
            return;
        }
    }

    const __dirname = path.resolve();
    const dbPath = path.join(__dirname, `./database/${options.id}.json`);
    const create_db_user = fs.existsSync(dbPath);
    const db_user = create_db_user ? fs.readJsonSync(dbPath) : {};

    let permissions;
    if (client && (!create_db_user || options?.EditPermissions || Object.keys(db_user?.permissions || {})?.length === 0)) {
        permissions = await getBotPermissions(client, options?.id, options?.type);
    }

    // منع حفظ أو إعادة إنشاء القنوات التي لا يملك البوت فيها صلاحية النشر (مثل القنوات المربوطة بالتعليقات فقط)
    if (options?.type === 'channel' && permissions && permissions.canSendMessages === false) {
        if (unwritableChannelsCooldown.size > 2000) unwritableChannelsCooldown.clear();
        unwritableChannelsCooldown.set(idKey, Date.now() + COOLDOWN_MS);
        if (create_db_user) {
            fs.removeSync(dbPath);
        }
        return;
    }

    if (!create_db_user) {
        if (permissions && permissions.canSendMessages === false) {
            return;
        }

        const opj = {
            id: options?.id || undefined,
            username: options?.username || undefined,
            name: options?.name || undefined,
            type: options?.type || undefined,
            status: options?.status || undefined,
            evenPost: options?.evenPost || undefined,
            message_id: options?.message_id || undefined,
            permissions: permissions || {},
        };

        fs.writeJsonSync(dbPath, opj, { spaces: '\t' });
        console.log(`The database has been created with ID ${options?.id}${options?.username ? ` and username @${options.username}` : ''}`);
    } else {
        if (options?.username) db_user.username = options.username;
        if (options?.name) db_user.name = options.name;
        if (options?.type) db_user.type = options.type;
        if (options?.message_id) db_user.message_id = options.message_id;

        // إذا كان السجل قد أُنشئ سابقاً من تصويت مسابقة في مجموعة ثم راسل المستخدم البوت في الخاص فعلياً
        if (db_user.quizOnly && options?.type === 'private') {
            delete db_user.quizOnly;
            db_user.evenPost = true;
        }

        if (options?.EditPermissions || Object.keys(db_user?.permissions || {})?.length === 0) {
            db_user.permissions = permissions || {};
        }

        fs.writeJsonSync(dbPath, db_user, { spaces: '\t' });
    }
}
