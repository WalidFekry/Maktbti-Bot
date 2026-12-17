import fs from 'fs-extra';
import path from 'path';
import getBotPermissions from './getBotPermissions.js';
import { getDisplayName } from './userPrefs.js';
import { invalidateDatabaseCache } from './get_database_telegram.js';

// كاش مؤقت (10 دقائق) للقنوات التي لا يملك البوت فيها صلاحية النشر لتجنب استدعاء getChatMember مع كل منشور
const unwritableChannelsCooldown = new Map();
const COOLDOWN_MS = 10 * 60 * 1000;

// خطافات تنظيف الذاكرة المؤقتة عند حذف مستخدم أو دردشة (لتجنب الاعتماد الدائري)
const chatPurgeListeners = new Set();

/**
 * Registers a callback invoked whenever a chat/user is permanently purged.
 * @param {(chatIdStr: string) => void} fn
 */
export function onChatPurged(fn) {
    if (typeof fn === 'function') chatPurgeListeners.add(fn);
}

/**
 * Removes all community records (group khatmas, sadaqah links, weekly challenges) owned by or referencing chatId.
 * Only writes to disk if a file was actually modified.
 * @param {string} idStr
 * @returns {boolean} True if any community record was modified/removed.
 */
function purgeCommunityDataForChat(idStr) {
    const baseDir = path.resolve();
    let changedAny = false;

    // 1. الختمات الجماعية (_group_khatmas.json)
    const khatmaPath = path.join(baseDir, './database/_group_khatmas.json');
    if (fs.existsSync(khatmaPath)) {
        try {
            const db = fs.readJsonSync(khatmaPath);
            let modified = false;
            for (const [code, k] of Object.entries(db)) {
                if (String(k?.ownerId) === idStr) {
                    delete db[code];
                    modified = true;
                    continue;
                }
                if (k?.parts && typeof k.parts === 'object') {
                    for (const [juz, part] of Object.entries(k.parts)) {
                        if (String(part?.byId) === idStr && part?.status === 'reserved') {
                            delete k.parts[juz];
                            modified = true;
                        }
                    }
                }
            }
            if (modified) {
                fs.writeJsonSync(khatmaPath, db, { spaces: '\t' });
                changedAny = true;
            }
        } catch {
            // ignore corrupt file
        }
    }

    // 2. روابط الصدقة الجارية والإهداءات (_sadaqah_links.json)
    const sadaqahPath = path.join(baseDir, './database/_sadaqah_links.json');
    if (fs.existsSync(sadaqahPath)) {
        try {
            const db = fs.readJsonSync(sadaqahPath);
            let modified = false;
            for (const [id, entry] of Object.entries(db)) {
                if (entry?.creatorId !== undefined && String(entry.creatorId) === idStr) {
                    delete db[id];
                    modified = true;
                }
            }
            if (modified) {
                fs.writeJsonSync(sadaqahPath, db, { spaces: '\t' });
                changedAny = true;
            }
        } catch {
            // ignore corrupt file
        }
    }

    // 3. تحدي الصحبة الصالحة الأسبوعي (_weekly_challenges.json)
    const challengePath = path.join(baseDir, './database/_weekly_challenges.json');
    if (fs.existsSync(challengePath)) {
        try {
            const db = fs.readJsonSync(challengePath);
            let modified = false;
            for (const [weekKey, entry] of Object.entries(db)) {
                if (Array.isArray(entry?.participants)) {
                    const before = entry.participants.length;
                    entry.participants = entry.participants.filter((uid) => String(uid) !== idStr);
                    if (entry.participants.length !== before) {
                        modified = true;
                    }
                    if (entry.participants.length === 0) {
                        delete db[weekKey];
                        modified = true;
                    }
                }
            }
            if (modified) {
                fs.writeJsonSync(challengePath, db, { spaces: '\t' });
                changedAny = true;
            }
        } catch {
            // ignore corrupt file
        }
    }

    return changedAny;
}

/**
 * Sweeps all community JSON files for orphaned records whose owners/participants no longer exist in database/.
 * @param {Set<string>} validChatIds
 */
export function purgeOrphanCommunityData(validChatIds) {
    const baseDir = path.resolve();
    let removedKhatmas = 0;
    let removedSadaqah = 0;
    let removedChallengeEntries = 0;

    // 1. _group_khatmas.json
    const khatmaPath = path.join(baseDir, './database/_group_khatmas.json');
    if (fs.existsSync(khatmaPath)) {
        try {
            const db = fs.readJsonSync(khatmaPath);
            let modified = false;
            for (const [code, k] of Object.entries(db)) {
                if (k?.ownerId && !validChatIds.has(String(k.ownerId))) {
                    delete db[code];
                    removedKhatmas++;
                    modified = true;
                    continue;
                }
                if (k?.parts && typeof k.parts === 'object') {
                    for (const [juz, part] of Object.entries(k.parts)) {
                        if (part?.status === 'reserved' && part?.byId && !validChatIds.has(String(part.byId))) {
                            delete k.parts[juz];
                            modified = true;
                        }
                    }
                }
            }
            if (modified) fs.writeJsonSync(khatmaPath, db, { spaces: '\t' });
        } catch {
            // ignore
        }
    }

    // 2. _sadaqah_links.json
    const sadaqahPath = path.join(baseDir, './database/_sadaqah_links.json');
    if (fs.existsSync(sadaqahPath)) {
        try {
            const db = fs.readJsonSync(sadaqahPath);
            let modified = false;
            for (const [id, entry] of Object.entries(db)) {
                if (entry?.creatorId && !validChatIds.has(String(entry.creatorId))) {
                    delete db[id];
                    removedSadaqah++;
                    modified = true;
                }
            }
            if (modified) fs.writeJsonSync(sadaqahPath, db, { spaces: '\t' });
        } catch {
            // ignore
        }
    }

    // 3. _weekly_challenges.json
    const challengePath = path.join(baseDir, './database/_weekly_challenges.json');
    if (fs.existsSync(challengePath)) {
        try {
            const db = fs.readJsonSync(challengePath);
            let modified = false;
            for (const [weekKey, entry] of Object.entries(db)) {
                if (Array.isArray(entry?.participants)) {
                    const before = entry.participants.length;
                    entry.participants = entry.participants.filter((uid) => validChatIds.has(String(uid)));
                    const diff = before - entry.participants.length;
                    if (diff > 0) {
                        removedChallengeEntries += diff;
                        modified = true;
                    }
                    if (entry.participants.length === 0) {
                        delete db[weekKey];
                        modified = true;
                    }
                }
            }
            if (modified) fs.writeJsonSync(challengePath, db, { spaces: '\t' });
        } catch {
            // ignore
        }
    }

    return {
        removedKhatmas,
        removedSadaqah,
        removedChallengeEntries,
        totalRemoved: removedKhatmas + removedSadaqah + removedChallengeEntries,
    };
}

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
 * Completely purges a chat/user's data from database/, community stores, and in-memory caches
 * when the user blocks the bot, is deactivated, deletes their account, or kicks the bot.
 * @param {string|number} chatId
 * @returns {boolean} True if any file or community record was removed.
 */
export function removeDeadChat(chatId) {
    if (chatId === undefined || chatId === null || !/^-?\d+$/.test(String(chatId))) {
        return false;
    }
    const idStr = String(chatId);
    let removed = false;

    const dbPath = path.join(path.resolve(), `./database/${idStr}.json`);
    if (fs.existsSync(dbPath)) {
        fs.removeSync(dbPath);
        removed = true;
    }

    if (purgeCommunityDataForChat(idStr)) {
        removed = true;
    }

    unwritableChannelsCooldown.delete(idStr);
    invalidateDatabaseCache();

    for (const fn of chatPurgeListeners) {
        try {
            fn(idStr);
        } catch {
            // ignore listener errors
        }
    }

    return removed;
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
        if (create_db_user) {
            removeDeadChat(options.id);
        }
        if (unwritableChannelsCooldown.size > 2000) unwritableChannelsCooldown.clear();
        unwritableChannelsCooldown.set(idKey, Date.now() + COOLDOWN_MS);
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
