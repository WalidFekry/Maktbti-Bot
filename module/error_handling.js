import fs from 'fs-extra';
import path from 'path';
import { isDeadChatError } from './broadcastUtils.js';
import { removeDeadChat } from './database_telegram.js';
import { invalidateDatabaseCache } from './get_database_telegram.js';
import { recordRuntimeError } from './healthMonitor.js';

export function redactSecrets(input) {
    if (!input) return '';
    return String(input).replace(/bot\d+:[A-Za-z0-9_-]+/g, 'bot<REDACTED>');
}

export default async (error, client) => {
    const __dirname = path.resolve();

    if (error?.response) {
        const desc = error.response.description || '';
        const chatId = error.on?.payload?.chat_id;
        const dbPath = chatId !== undefined && /^-?\d+$/.test(String(chatId))
            ? path.join(__dirname, `./database/${chatId}.json`)
            : null;

        // إذا تمت ترقية المجموعة إلى مجموعة فائقة
        if (desc === 'Bad Request: group chat was upgraded to a supergroup chat') {
            const id_new = error.response.parameters?.migrate_to_chat_id;
            if (dbPath && fs.existsSync(dbPath) && id_new !== undefined && /^-?\d+$/.test(String(id_new))) {
                const fileOld = fs.readJsonSync(dbPath);
                fileOld.id = id_new;
                fileOld.type = 'supergroup';
                fs.writeJsonSync(path.join(__dirname, `./database/${id_new}.json`), fileOld, { spaces: '\t' });
                fs.removeSync(dbPath);
                invalidateDatabaseCache();
            } else if (chatId !== undefined) {
                removeDeadChat(chatId);
            }
        }

        // حساب محذوف أو حظر البوت أو طرده أو دردشة غير متاحة أو بدون صلاحيات إرسال — حذف فوري وشامل لكل بياناته
        else if (isDeadChatError(desc)) {
            if (chatId !== undefined) removeDeadChat(chatId);
        }

        // إذا لم يتم العثور على الرسالة لحذفها أو تعذر حذفها
        else if (
            desc === 'Bad Request: message to delete not found' ||
            desc === "Bad Request: message can't be deleted for everyone"
        ) {
            const message_id = error.on?.payload?.message_id;
            if (dbPath && fs.existsSync(dbPath)) {
                const fileJson = fs.readJsonSync(dbPath);
                if (fileJson?.message_id || fileJson?.message_id !== message_id) {
                    delete fileJson.message_id;
                    fs.writeJsonSync(dbPath, fileJson, { spaces: '\t' });
                }
            }
        }

        else {
            const method = error.on?.method || 'unknown';
            console.error(`❌ TelegramError [${error.response.error_code}] on ${method} (${chatId ?? '-'}): ${redactSecrets(desc)}`);
            recordRuntimeError(`Telegram:${method}`, desc);
        }
    } else if (
        error?.code === 'ECONNRESET' ||
        error?.code === 'ETIMEDOUT' ||
        error?.code === 'ENOTFOUND' ||
        error?.code === 'EAI_AGAIN'
    ) {
        console.warn(`⚠️ Transient network error (${error.code}): ${redactSecrets(error.message)}`);
    } else {
        console.error('❌ App Error:', redactSecrets(error?.message || String(error)));
        recordRuntimeError('AppError', error);
    }
};
