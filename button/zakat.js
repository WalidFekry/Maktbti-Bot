import { saveChatFromCtx } from '../module/database_telegram.js';
import { readChatRecord, updateChatRecord } from '../module/userPrefs.js';
import { getHijriParts } from '../module/smartCalendar.js';
import { safeEditOrReply } from '../module/uiHelpers.js';

export default async function zakatButton(client, Markup) {
    client.action('zakat', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        await ctx.scene.enter('zakat');
    });

    client.action('zakat_save_hawl', async (ctx) => {
        await saveChatFromCtx(ctx, client);
        const record = readChatRecord(ctx?.chat?.id) || {};
        const offset = Number.isInteger(record?.hijriOffset) ? record.hijriOffset : null;
        const { hMonth, hDay, hijriFormatted } = getHijriParts(offset);

        updateChatRecord(ctx?.chat?.id, (data) => {
            data.zakatAnniversary = {
                iMonth: hMonth,
                iDay: hDay,
                label: hijriFormatted,
                savedAt: new Date().toISOString().slice(0, 10),
            };
        });

        await ctx.answerCbQuery('✅ تم حفظ موعد حول زكاتك الهجري!').catch(() => {});
        await safeEditOrReply(
            ctx,
            `<b>📅 تم حفظ مُذكّر حَول الزكاة الشخصي بنجاح!</b>\n\n` +
                `🗓️ موعد الحَول الهجري: <b>${hDay}/${hMonth} هـ</b> (المسجّل يوم ${hijriFormatted} هـ)\n\n` +
                `سيذكّرك البوت تلقائياً قبل حلول الحول بـ 7 أيام وفي يوم الحول بإذن الله 🌿`,
            Markup.inlineKeyboard([
                [Markup.button.callback('🗑️ إلغاء تذكير الحول', 'zakat_clear_hawl')],
                [Markup.button.callback('💰 حاسبة الزكاة', 'zakat'), Markup.button.callback('القائمة الرئيسية 🏠', 'start')],
            ])
        );
    });

    client.action('zakat_clear_hawl', async (ctx) => {
        updateChatRecord(ctx?.chat?.id, (data) => {
            delete data.zakatAnniversary;
        });
        await ctx.answerCbQuery('🗑️ تم إلغاء تذكير حول الزكاة').catch(() => {});
        await safeEditOrReply(
            ctx,
            '🗑️ تم إلغاء تذكير حول الزكاة الشخصي.',
            Markup.inlineKeyboard([
                [Markup.button.callback('💰 حاسبة الزكاة', 'zakat')],
                [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
            ])
        );
    });
}
