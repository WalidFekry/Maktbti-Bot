import { readChatRecord, updateChatRecord } from './userPrefs.js';

/**
 * يقوم بتفعيل أو تعطيل الرسائل المجدولة في البوت عبر الرسائل النصية ("تفعيل" / "تعطيل").
 * يتحقق من صلاحية المشرف عبر معرّف المستخدم (user.id) بأمان بدلاً من اسم المستخدم.
 * @param {object} ctx - سياق رسالة تيليجرام
 */
export default async function handleScheduledMessages(ctx) {
    const id_chat = ctx?.chat?.id;
    const type = ctx?.chat?.type;
    const body = ctx?.message?.text?.trim();
    const message_id = ctx?.message?.message_id;

    if (body !== 'تعطيل' && body !== 'تفعيل') return;
    if (!id_chat || !/^-?\d+$/.test(String(id_chat))) return;

    const fileJson = readChatRecord(id_chat);
    if (!fileJson) return;

    const isGroup = type === 'group' || type === 'supergroup';
    if (isGroup) {
        const admins = await ctx?.getChatAdministrators().catch(() => []);
        const isAdmin = admins.some((e) => e?.user?.id === ctx?.from?.id);
        if (!isAdmin) {
            const actionWord = body === 'تعطيل' ? 'لتعطيل' : 'لتفعيل';
            await ctx.reply(`يجب أن تكون مشرفاً ${actionWord} الرسائل المجدولة !!`, { reply_to_message_id: message_id });
            return;
        }
    } else if (type !== 'private') {
        return;
    }

    if (body === 'تعطيل') {
        if (fileJson.evenPost !== false) {
            updateChatRecord(id_chat, (data) => {
                data.evenPost = false;
            });
            await ctx.reply('لقد تم تعطيل الرسائل المجدولة \nلإعادة التفعيل ارسل كلمة تفعيل', { reply_to_message_id: message_id });
        } else {
            await ctx.reply('الرسائل المجدولة معطلة بالفعل !!', { reply_to_message_id: message_id });
        }
    } else {
        if (fileJson.evenPost === false || fileJson.evenPost === undefined) {
            updateChatRecord(id_chat, (data) => {
                data.evenPost = true;
            });
            const msg = isGroup
                ? 'لقد تم تفعيل الرسائل المجدولة ✅'
                : 'لقد تم تفعيل الرسائل المجدولة \nلإعادة التعطيل ارسل كلمة تعطيل';
            await ctx.reply(msg, { reply_to_message_id: message_id });
        } else {
            await ctx.reply('الرسائل المجدولة مفعلة بالفعل !!', { reply_to_message_id: message_id });
        }
    }
}
