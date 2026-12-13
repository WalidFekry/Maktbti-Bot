import fs from 'fs-extra';
import path from 'path';
import { saveChatFromCtx } from '../module/database_telegram.js';
import { CARD_THEMES, checkCardRateLimit, generateAyahCard } from '../module/cardStudio.js';

const quran = fs.readJsonSync(path.join(path.resolve(), './files/json/quran.json'));

export function buildThemeKeyboard(prefix, Markup) {
    const entries = Object.entries(CARD_THEMES);
    const rows = [
        [
            Markup.button.callback(entries[0][1].label, `${prefix}_${entries[0][0]}`),
            Markup.button.callback(entries[1][1].label, `${prefix}_${entries[1][0]}`),
        ],
        [
            Markup.button.callback(entries[2][1].label, `${prefix}_${entries[2][0]}`),
            Markup.button.callback(entries[3][1].label, `${prefix}_${entries[3][0]}`),
        ],
        [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
    ];
    return Markup.inlineKeyboard(rows);
}

export default async function cardStudioButton(client, Markup) {
    client.action('card_studio', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        await ctx.scene.enter('card_studio');
    });

    client.action(/^card_from_(\d+)_(\d+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const suraNo = Number(ctx.match[1]);
        const ayaNo = Number(ctx.match[2]);
        const keyboard = buildThemeKeyboard(`card_render_${suraNo}_${ayaNo}`, Markup);
        await ctx.reply('<b>🎨 اختر تصميم البطاقة القرآنية:</b>', {
            parse_mode: 'HTML',
            reply_markup: keyboard.reply_markup,
        });
    });

    client.action(/^card_render_(\d+)_(\d+)_([a-z]+)$/, async (ctx) => {
        const suraNo = Number(ctx.match[1]);
        const ayaNo = Number(ctx.match[2]);
        const themeKey = ctx.match[3];

        if (!checkCardRateLimit(ctx?.from?.id)) {
            return ctx.answerCbQuery('⏳ وصلت للحد الأقصى (5 بطاقات في الساعة)، حاول لاحقاً.', { show_alert: true }).catch(() => {});
        }

        await ctx.answerCbQuery('🎨 جاري تصميم البطاقة...').catch(() => {});
        const sura = quran.find((s) => Number(s.number) === suraNo);
        const verse = sura?.array_verses?.[0]?.find((v) => Number(v.id) === ayaNo);
        if (!sura || !verse) return;

        const footerName = ctx?.chat?.username
            ? `@${ctx.chat.username}`
            : ctx?.chat?.first_name ?? ctx?.chat?.title ?? '';

        const result = await generateAyahCard({
            title: `سورة ${sura.name} – الآية ${verse.id}`,
            mainText: `﴿ ${verse.ar} ﴾`,
            footerName,
            themeKey,
        });

        if (result?.success && result?.buffer) {
            await ctx.replyWithPhoto(
                { source: result.buffer, filename: `ayah_${suraNo}_${ayaNo}.jpeg` },
                {
                    caption: `🎨 <b>سورة ${sura.name} – الآية ${verse.id}</b>\nتم التصميم عبر @maktbti_bot`,
                    parse_mode: 'HTML',
                    reply_markup: Markup.inlineKeyboard([
                        [Markup.button.callback('🎨 تصميم بطاقة أخرى', 'card_studio')],
                        [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
                    ]).reply_markup,
                }
            );
        } else {
            await ctx.reply('⚠️ تعذر إنشاء البطاقة حالياً، حاول مرة أخرى لاحقاً.');
        }
    });
}
