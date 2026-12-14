import moment from 'moment-hijri';
import { saveChatFromCtx } from '../module/database_telegram.js';
import { checkCardRateLimit, generateAyahCard } from '../module/cardStudio.js';
import { getAdjustedHijriMoment } from '../module/smartCalendar.js';
import { readChatRecord } from '../module/userPrefs.js';

const OCCASIONS = [
    { name: '🌙 شهر رمضان المبارك', iMonth: 9, iDay: 1 },
    { name: '🌿 ليلة 27 رمضان', iMonth: 9, iDay: 27 },
    { name: '🎉 عيد الفطر المبارك', iMonth: 10, iDay: 1 },
    { name: '⛰️ يوم عرفة', iMonth: 12, iDay: 9 },
    { name: '🐑 عيد الأضحى المبارك', iMonth: 12, iDay: 10 },
    { name: '🗓️ رأس السنة الهجرية', iMonth: 1, iDay: 1 },
    { name: '📿 يوم عاشوراء', iMonth: 1, iDay: 10 },
];

export function getUpcomingOccasions(userOffset = null) {
    const now = getAdjustedHijriMoment(userOffset).startOf('day');
    const currentHYear = now.iYear();

    return OCCASIONS.map((occ) => {
        let target = moment(`${currentHYear}/${occ.iMonth}/${occ.iDay}`, 'iYYYY/iM/iD').startOf('day');
        if (target.isBefore(now)) {
            target = moment(`${currentHYear + 1}/${occ.iMonth}/${occ.iDay}`, 'iYYYY/iM/iD').startOf('day');
        }
        const daysLeft = target.diff(now, 'days');
        return {
            ...occ,
            daysLeft,
            hijriDate: target.locale('ar-SA').format('iD iMMMM iYYYY'),
            gregDate: moment().startOf('day').add(daysLeft, 'days').locale('en').format('YYYY/M/D'),
        };
    }).sort((a, b) => a.daysLeft - b.daysLeft);
}

export default async function islamicCountdownButton(client, Markup) {
    client.action('islamic_countdown', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);

        const record = readChatRecord(ctx?.chat?.id) || {};
        const offset = Number.isInteger(record?.hijriOffset) ? record.hijriOffset : null;
        const list = getUpcomingOccasions(offset);
        const todayHijri = getAdjustedHijriMoment(offset).locale('ar-SA').format('iD iMMMM iYYYY');

        let message = `<b>🌙 العدّ التنازلي للمناسبات الإسلامية</b>\n`;
        message += `📅 اليوم: <b>${todayHijri} هـ</b>\n\n`;

        for (const item of list) {
            const status = item.daysLeft === 0 ? 'اليوم 🎉' : `متبقي <b>${item.daysLeft}</b> يوم`;
            message += `${item.name}\n⏳ ${status} — <i>(${item.gregDate} م)</i>\n\n`;
        }

        const keyboard = Markup.inlineKeyboard([
            [Markup.button.callback('🎨 تصميم بطاقة لأقرب مناسبة', 'countdown_card')],
            [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
        ]);

        await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
    });

    client.action('countdown_card', async (ctx) => {
        if (!checkCardRateLimit(ctx?.from?.id)) {
            return ctx.answerCbQuery('⏳ وصلت للحد الأقصى (5 بطاقات في الساعة)، حاول لاحقاً.', { show_alert: true }).catch(() => {});
        }
        await ctx.answerCbQuery('🎨 جاري تصميم بطاقة العدّ التنازلي...').catch(() => {});

        const nextOcc = getUpcomingOccasions()[0];
        const footerName = ctx?.chat?.username
            ? `@${ctx.chat.username}`
            : ctx?.chat?.first_name ?? ctx?.chat?.title ?? '';

        const mainText =
            nextOcc.daysLeft === 0
                ? `${nextOcc.name}\nاليوم بحمد الله!\nكل عام وأنتم بخير`
                : `متبقي ${nextOcc.daysLeft} يوماً على\n${nextOcc.name}\nالموافق ${nextOcc.gregDate} م`;

        const result = await generateAyahCard({
            title: 'المناسبات الإسلامية',
            mainText,
            footerName,
            themeKey: 'burgundy',
        });

        if (result?.success && result?.buffer) {
            await ctx.replyWithPhoto(
                { source: result.buffer, filename: 'islamic_countdown.jpeg' },
                { caption: `${nextOcc.name} — متبقي ${nextOcc.daysLeft} يوم 🌙\n@maktbti_bot` }
            );
        } else {
            await ctx.reply('⚠️ تعذر إنشاء البطاقة حالياً.');
        }
    });
}
