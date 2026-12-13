import fs from 'fs-extra';
import path from 'path';

export default async (error, client) => {

    const __dirname = path.resolve();

    if (error?.response) {
        const chatId = error.on?.payload?.chat_id;
        const dbPath = chatId !== undefined && /^-?\d+$/.test(String(chatId))
            ? path.join(__dirname, `./database/${chatId}.json`)
            : null;

        // إذا تمت ترقية المجموعة إلى مجموعة فائقة
        if (error.response.description === "Bad Request: group chat was upgraded to a supergroup chat") {
            let id_new = error.response.parameters?.migrate_to_chat_id;
            if (dbPath && fs.existsSync(dbPath) && id_new !== undefined && /^-?\d+$/.test(String(id_new))) {
                let fileOld = fs.readJsonSync(dbPath);
                fileOld.id = id_new;
                fs.writeJsonSync(path.join(__dirname, `./database/${id_new}.json`), fileOld);
                fs.removeSync(dbPath);
            }
        }

        // إذا تم تعطيل المستخدم
        else if (error.response.description === "Forbidden: user is deactivated") {
            if (dbPath && fs.existsSync(dbPath)) fs.removeSync(dbPath);
        }

        // إذا لم يكن لديك الصلاحيات الكافية لإرسال الفيديوهات
        else if (error.response.description === "Bad Request: not enough rights to send videos to the chat") {
            if (dbPath && fs.existsSync(dbPath)) {
                let fileJson = fs.readJsonSync(dbPath);
                fileJson.permissions = fileJson.permissions || {};
                fileJson.permissions.canSendMessages = false;
                fs.writeJsonSync(dbPath, fileJson);
            }
            if (chatId !== undefined) {
                let message = 'طلب غير صالح: لا توجد حقوق كافية لإرسال مقاطع فيديو إلى الدردشة'
                await client.telegram.sendMessage(chatId, message).catch(() => {});
            }
        }

        // إذا لم يكن لديك الصلاحيات الكافية لإرسال الصور
        else if (error.response.description === "Bad Request: not enough rights to send photos to the chat") {
            if (dbPath && fs.existsSync(dbPath)) {
                let fileJson = fs.readJsonSync(dbPath);
                fileJson.permissions = fileJson.permissions || {};
                fileJson.permissions.canSendMessages = false;
                fs.writeJsonSync(dbPath, fileJson);
            }
            if (chatId !== undefined) {
                let message = 'طلب غير صالح: لا توجد حقوق كافية لإرسال الصور إلى الدردشة'
                await client.telegram.sendMessage(chatId, message).catch(() => {});
            }
        }

        // إذا لم يكن لديك الصلاحيات الكافية لإرسال رسائل نصية
        else if (error.response.description === "Bad Request: not enough rights to send text messages to the chat") {
            if (dbPath && fs.existsSync(dbPath)) {
                let fileJson = fs.readJsonSync(dbPath);
                fileJson.permissions = fileJson.permissions || {};
                fileJson.permissions.canSendMessages = false;
                fs.writeJsonSync(dbPath, fileJson);
            }
        }

        // إذا تم حظر البوت من قبل المستخدم
        else if (error.response.description === "Forbidden: bot was blocked by the user") {
            if (dbPath && fs.existsSync(dbPath)) fs.removeSync(dbPath);
        }

        // إذا لم يتم العثور على الدردشة
        else if (error.response.description === "Bad Request: chat not found") {
            if (dbPath && fs.existsSync(dbPath)) fs.removeSync(dbPath);
        }

        // إذا تم طرد البوت من المجموعة الفائقة
        else if (error.response.description === "Forbidden: bot was kicked from the supergroup chat") {
            if (dbPath && fs.existsSync(dbPath)) fs.removeSync(dbPath);
        }

        // إذا لم يتم العثور على الرسالة لحذفها
        else if (error.response.description === "Bad Request: message to delete not found") {
            let message_id = error.on?.payload?.message_id;
            if (dbPath && fs.existsSync(dbPath)) {
                let fileJson = fs.readJsonSync(dbPath);
                if (fileJson?.message_id || fileJson?.message_id !== message_id) {
                    delete fileJson.message_id;
                    fs.writeJsonSync(dbPath, fileJson);
                }
            }
        }

        // إذا لم يتمكن البوت من حذف الرسالة للجميع
        else if (error.response.description === "Bad Request: message can't be deleted for everyone") {
            let message_id = error.on?.payload?.message_id;
            if (dbPath && fs.existsSync(dbPath)) {
                let fileJson = fs.readJsonSync(dbPath);
                if (fileJson?.message_id || fileJson?.message_id !== message_id) {
                    delete fileJson.message_id;
                    fs.writeJsonSync(dbPath, fileJson);
                }
            }
        }

        else {
            console.log(error);
        }
    }

    else {
        console.log(error);
    }
}