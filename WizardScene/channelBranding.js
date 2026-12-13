import { Scenes, Markup } from 'telegraf';
import { saveChatFromCtx } from '../module/database_telegram.js';
import { updateChatRecord } from '../module/userPrefs.js';
import escapeHtml from '../module/escapeHtml.js';

const backButton = Markup.inlineKeyboard([[Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')]]);

export default new Scenes.WizardScene(
    'channel_branding',
    async (ctx) => {
        await ctx.reply(
            '<b>📢 أدخل التوقيع الجديد</b> (مثلاً: <code>@my_channel</code> أو <code>قناة النور الإسلامية</code> — بحد أقصى 40 حرفاً):',
            { parse_mode: 'HTML', reply_markup: backButton.reply_markup }
        );
        return ctx.wizard.next();
    },
    async (ctx, next) => {
        if (ctx.callbackQuery) {
            await ctx.scene.leave();
            return next();
        }
        const text = ctx?.message?.text?.trim();
        if (!text) return ctx.scene.enter('start');

        const signature = text.slice(0, 40);
        await saveChatFromCtx(ctx);
        updateChatRecord(ctx?.chat?.id, (data) => {
            data.customSignature = signature;
        });

        await ctx.reply(
            `✅ تم حفظ التوقيع بنجاح: <b>${escapeHtml(signature)}</b>\nسيظهر الآن تلقائياً على جميع البطاقات التي تصممها 🎨`,
            {
                parse_mode: 'HTML',
                reply_markup: Markup.inlineKeyboard([
                    [Markup.button.callback('🎨 جرّب تصميم بطاقة الآن', 'card_studio')],
                    [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
                ]).reply_markup,
            }
        );
        return ctx.scene.leave();
    }
);
