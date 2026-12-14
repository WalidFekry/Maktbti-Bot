import { saveChatFromCtx } from '../module/database_telegram.js';
import { readChatRecord, updateChatRecord } from '../module/userPrefs.js';
import { getHijriParts, isFastingProhibited, getUpcomingFastingDays } from '../module/smartCalendar.js';
import { getTodayStr, safeEditOrReply } from '../module/uiHelpers.js';

function renderFastingView(record, Markup) {
    const offset = Number.isInteger(record?.hijriOffset) ? record.hijriOffset : null;
    const { hMonth, hDay, hijriFormatted } = getHijriParts(offset);
    const guard = isFastingProhibited(hMonth, hDay);
    const upcoming = getUpcomingFastingDays(offset, 6);
    const stats = record?.fasting || { count: 0, intendedDate: null, dates: [] };
    const today = getTodayStr();
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

    let message = `<b>🌙 رفيق الصيام التطوعي الذكي</b>\n`;
    message += `📅 اليوم: <b>${hijriFormatted} هـ</b>\n`;
    message += `🏆 أيام صيامك المسجّلة: <b>${stats.count || 0}</b> يوماً\n\n`;

    if (guard.prohibited) {
        message += `⚠️ <b>تنبيه شرعي اليوم:</b> ${guard.reason}\n\n`;
    }

    message += `<b>📌 أقرب أيام الصيام المستحبة القادمة:</b>\n`;
    for (const item of upcoming) {
        const when = item.daysAway === 0 ? 'اليوم' : item.daysAway === 1 ? 'غداً' : `بعد ${item.daysAway} أيام`;
        message += `• <b>${item.label}</b> — ${when}\n   <i>(${item.dayNameAr} ${item.hijriDate} هـ • ${item.gregDate} م)</i>\n`;
    }

    message += `\n<i>ℹ️ يُراعى تلقائياً منع أي تذكير صيام في عيد الفطر وعيد الأضحى وأيام التشريق (11–13 ذي الحجة).</i>`;

    const intendDone = stats.intendedDate === tomorrow;
    const fastedToday = Array.isArray(stats.dates) && stats.dates.includes(today);

    const rows = [
        [
            Markup.button.callback(intendDone ? '✅ نويت صيام الغد' : '🌙 نويت الصيام غداً', 'fasting_intend'),
            Markup.button.callback(fastedToday ? '✅ صمتُ اليوم (تقبّل الله!)' : '🤲 سجّل صيامي اليوم', 'fasting_log_today'),
        ],
        [
            Markup.button.callback('⚙️ تفعيل/تعديل تذكيرات الصيام', 'notification_settings'),
            Markup.button.callback('🕌 عباداتي اليوم', 'worship_hub'),
        ],
        [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
    ];

    return { message, keyboard: Markup.inlineKeyboard(rows) };
}

export default async function fastingButton(client, Markup) {
    client.action('fasting', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const record = readChatRecord(ctx?.chat?.id) || {};
        const { message, keyboard } = renderFastingView(record, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action('fasting_intend', async (ctx) => {
        await saveChatFromCtx(ctx, client);
        const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
        const updated = updateChatRecord(ctx?.chat?.id, (data) => {
            data.fasting = data.fasting || { count: 0, intendedDate: null, dates: [] };
            data.fasting.intendedDate = tomorrow;
        });
        await ctx.answerCbQuery('🌙 تقبّل الله نيتك! أعانك الله على الصيام غداً').catch(() => {});
        const { message, keyboard } = renderFastingView(updated || {}, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action('fasting_log_today', async (ctx) => {
        await saveChatFromCtx(ctx, client);
        const record = readChatRecord(ctx?.chat?.id) || {};
        const { hMonth, hDay } = getHijriParts(Number.isInteger(record?.hijriOffset) ? record.hijriOffset : null);
        const guard = isFastingProhibited(hMonth, hDay);
        if (guard.prohibited) {
            return ctx.answerCbQuery(`⚠️ ${guard.reason}`, { show_alert: true }).catch(() => {});
        }

        const today = getTodayStr();
        let added = false;
        const updated = updateChatRecord(ctx?.chat?.id, (data) => {
            data.fasting = data.fasting || { count: 0, intendedDate: null, dates: [] };
            data.fasting.dates = Array.isArray(data.fasting.dates) ? data.fasting.dates : [];
            if (!data.fasting.dates.includes(today)) {
                data.fasting.dates.push(today);
                if (data.fasting.dates.length > 120) data.fasting.dates = data.fasting.dates.slice(-120);
                data.fasting.count = (data.fasting.count || 0) + 1;
                added = true;
            }
        });
        await ctx
            .answerCbQuery(added ? '🎉 تقبّل الله صيامك! تم تسجيل اليوم في سجل صيامك' : '✅ تم تسجيل صيام اليوم مسبقاً')
            .catch(() => {});
        const { message, keyboard } = renderFastingView(updated || {}, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });
}
