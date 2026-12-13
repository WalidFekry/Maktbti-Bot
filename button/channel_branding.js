import { saveChatFromCtx } from '../module/database_telegram.js';
import { readChatRecord, updateChatRecord } from '../module/userPrefs.js';
import escapeHtml from '../module/escapeHtml.js';

export default async function channelBrandingButton(client, Markup) {
    client.action('channel_branding', async (ctx) => {
        await ctx.answerCbQuery().catch(() => { });
        await saveChatFromCtx(ctx, client);
        const record = readChatRecord(ctx?.chat?.id) || {};
        const current = record.customSignature;

        const message =
            '<b>📢 تخصيص توقيع القناة / الاسم على البطاقات</b>\n\n' +
            `التوقيع الحالي: <b>${current ? escapeHtml(current) : 'الافتراضي (اسمك أو معرفك)'}</b>\n\n` +
            'يمكنك تعيين اسم قناتك أو معرفها (مثلاً <code>@Walid_Fekry</code>) ليظهر تلقائياً أسفل البطاقات التي تصممها.';

        const keyboard = Markup.inlineKeyboard([
            [Markup.button.callback('✏️ تعيين / تغيير التوقيع', 'branding_set')],
            ...(current ? [[Markup.button.callback('♻️ استعادة التوقيع الافتراضي', 'branding_reset')]] : []),
            [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
        ]);

        await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
    });

    client.action('branding_set', async (ctx) => {
        await ctx.answerCbQuery().catch(() => { });
        await ctx.scene.enter('channel_branding');
    });

    client.action('branding_reset', async (ctx) => {
        updateChatRecord(ctx?.chat?.id, (data) => {
            delete data.customSignature;
        });
        await ctx.answerCbQuery('♻️ تم استعادة التوقيع الافتراضي').catch(() => { });
        await ctx.reply('✅ تم استعادة التوقيع الافتراضي بنجاح.');
    });
}
