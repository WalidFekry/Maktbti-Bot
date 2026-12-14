import fs from 'fs-extra';
import path from 'path';
import getBotPermissions from './getBotPermissions.js';
import { getDisplayName } from './userPrefs.js';

/**
 * Extracts chat metadata from a Telegraf context and persists it to the database.
 * @param {object} ctx - Telegraf context.
 * @param {object} [client] - Telegraf bot instance.
 * @param {object} [extra] - Additional fields (e.g. EditPermissions, status, evenPost).
 */
export async function saveChatFromCtx(ctx, client, extra = {}) {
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

    // Get the current working directory
    const __dirname = path.resolve();
    const dbPath = path.join(__dirname, `./database/${options.id}.json`);

    // Check if the user's database file already exists
    const create_db_user = fs.existsSync(dbPath);
    // If the user's database file already exists, update the data
    const db_user = create_db_user ? fs.readJsonSync(dbPath) : {};

    let permissions

    // تحقق من وجود معلمة "client" واستدعاء وظيفة "getBotPermissions".
    if (client && (!create_db_user || options?.EditPermissions || Object.keys(db_user?.permissions || {})?.length === 0)) {
        permissions = await getBotPermissions(client, options?.id, options?.type);
    }
    // If the user's database file doesn't exist, create it and write the data
    if (!create_db_user) {
        
        const opj = {
            id: options?.id || undefined,
            username: options?.username || undefined,
            name: options?.name || undefined,
            type: options?.type || undefined,
            status: options?.status || undefined,
            evenPost: options?.evenPost || undefined,
            message_id: options?.message_id || undefined,
            permissions: permissions || {}
        };

        // Write the data to the user's database file
        fs.writeJsonSync(path.join(__dirname, `./database/${options?.id}.json`), opj, { spaces: '\t' });
        console.log(`The database has been created with ID ${options?.id} and username @${options?.username}`);
        
    } else {

        // Update the properties if they are provided
        if (options?.username) {
            db_user.username = options?.username;
        }
        if (options?.name) {
            db_user.name = options?.name;
        }
        if (options?.type) {
            db_user.type = options?.type;
        }
        if (options?.message_id) {
            db_user.message_id = options?.message_id;
        }
        if (options?.EditPermissions || Object.keys(db_user?.permissions || {})?.length === 0) {
            db_user.permissions = permissions || {};
        }
        // Write the updated data to the user's database file
        fs.writeJsonSync(path.join(__dirname, `./database/${options?.id}.json`), db_user, { spaces: '\t' });
    }

}