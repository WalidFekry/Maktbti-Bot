import fs from 'fs-extra';
import path from 'path';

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
            } else if (dbPath && fs.existsSync(dbPath)) {
                fs.removeSync(dbPath);
            }
        }

        // حساب محذوف أو حظر البوت أو طرده أو لم يبدأ محادثة خاصة أو حساب بوت آخر
        else if (
            desc === 'Forbidden: user is deactivated' ||
            desc === 'Forbidden: bot was blocked by the user' ||
            desc === 'Bad Request: chat not found' ||
            desc === 'Forbidden: bot was kicked from the supergroup chat' ||
            desc === 'Forbidden: bot was kicked from the group chat' ||
            desc === 'Forbidden: bot was kicked from the channel chat' ||
            desc === "Forbidden: bot can't initiate conversation with a user" ||
            desc === 'Bad Request: USER_BOT_TO_BOT_DISABLED' ||
            desc === 'Forbidden: user is a bot'
        ) {
            if (dbPath && fs.existsSync(dbPath)) fs.removeSync(dbPath);
        }

        // إذا لم يكن لديك الصلاحيات الكافية لإرسال الفيديوهات
        else if (desc === 'Bad Request: not enough rights to send videos to the chat') {
            if (dbPath && fs.existsSync(dbPath)) {
                const fileJson = fs.readJsonSync(dbPath);
                fileJson.permissions = fileJson.permissions || {};
                fileJson.permissions.canSendMessages = false;
                fs.writeJsonSync(dbPath, fileJson, { spaces: '\t' });
            }
            if (chatId !== undefined) {
                const message = 'طلب غير صالح: لا توجد حقوق كافية لإرسال مقاطع فيديو إلى الدردشة';
                await client.telegram.sendMessage(chatId, message).catch(() => {});
            }
        }

        // إذا لم يكن لديك الصلاحيات الكافية لإرسال الصور
        else if (desc === 'Bad Request: not enough rights to send photos to the chat') {
            if (dbPath && fs.existsSync(dbPath)) {
                const fileJson = fs.readJsonSync(dbPath);
                fileJson.permissions = fileJson.permissions || {};
                fileJson.permissions.canSendMessages = false;
                fs.writeJsonSync(dbPath, fileJson, { spaces: '\t' });
            }
            if (chatId !== undefined) {
                const message = 'طلب غير صالح: لا توجد حقوق كافية لإرسال الصور إلى الدردشة';
                await client.telegram.sendMessage(chatId, message).catch(() => {});
            }
        }

        // إذا لم يكن لديك الصلاحيات الكافية لإرسال رسائل نصية
        else if (desc === 'Bad Request: not enough rights to send text messages to the chat') {
            if (dbPath && fs.existsSync(dbPath)) {
                const fileJson = fs.readJsonSync(dbPath);
                fileJson.permissions = fileJson.permissions || {};
                fileJson.permissions.canSendMessages = false;
                fs.writeJsonSync(dbPath, fileJson, { spaces: '\t' });
            }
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
    }
};
