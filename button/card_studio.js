import fs from 'fs-extra';
import path from 'path';
import { saveChatFromCtx } from '../module/database_telegram.js';
import { CARD_THEMES, checkCardRateLimit, generateAyahCard } from '../module/cardStudio.js';
import { getEffectiveFooterName } from '../module/userPrefs.js';

const quran = fs.readJsonSync(path.join(path.resolve(), './files/json/quran.json'));

const GREETING_TEMPLATES = {
    jumuah: { label: '🕌 جمعة مباركة', title: 'جمعة مباركة', text: 'طابت جمعتكم بذكر الله والصلاة على نبيه ﷺ، وتقبّل الله منكم صالح الأعمال.', theme: 'emerald' },
    ramadan: { label: '🌙 رمضان مبارك', title: 'رمضان مبارك', text: 'مبارك عليكم الشهر الكريم، أعاننا الله وإياكم على صيامه وقيامه وتلاوة كتابه.', theme: 'midnight' },
    eid: { label: '🎉 عيد مبارك', title: 'عيد مبارك', text: 'تقبّل الله منا ومنكم صالح الأعمال، وكل عام وأنتم إلى الله أقرب وبأتمّ سرور وعافية.', theme: 'burgundy' },
    baby: { label: '👶 تهنئة مولود', title: 'مبارك المولود', text: 'بارك الله لك في الموهوب لك، وشكرت الواهب، وبلغ أشده، ورُزقت برّه.', theme: 'parchment' },
    marriage: { label: '💍 تهنئة زواج', title: 'تهنئة زواج مبارك', text: 'بارك الله لكما وبارك عليكما وجمع بينكما في خير وعلى خير.', theme: 'burgundy' },
};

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
        const keyboard = Markup.inlineKeyboard([
            [Markup.button.callback('📖 تصميم بطاقة آية أو ذكر مخصص', 'card_studio_custom')],
            [Markup.button.callback('🎉 بطاقات تهنئة إسلامية جاهزة', 'greeting_cards')],
            [Markup.button.callback('📢 تخصيص توقيع القناة / الاسم', 'channel_branding')],
            [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
        ]);
        await ctx.reply('<b>🎨 استوديو تصميم البطاقات الإسلامية</b>\n\nاختر نوع البطاقة التي تريد تصميمها:', {
            parse_mode: 'HTML',
            reply_markup: keyboard.reply_markup,
        });
    });

    client.action('card_studio_custom', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await ctx.scene.enter('card_studio');
    });

    client.action('greeting_cards', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const rows = Object.entries(GREETING_TEMPLATES).map(([key, tpl]) => [
            Markup.button.callback(tpl.label, `greet_render_${key}`),
        ]);
        rows.push([Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')]);
        await ctx.editMessageText('<b>🎉 اختر قالب التهنئة الجاهز:</b>', {
            parse_mode: 'HTML',
            reply_markup: Markup.inlineKeyboard(rows).reply_markup,
        }).catch(async () => {
            await ctx.reply('<b>🎉 اختر قالب التهنئة الجاهز:</b>', {
                parse_mode: 'HTML',
                reply_markup: Markup.inlineKeyboard(rows).reply_markup,
            });
        });
    });

    client.action(/^greet_render_([a-z]+)$/, async (ctx) => {
        const tpl = GREETING_TEMPLATES[ctx.match[1]];
        if (!tpl) return;
        if (!checkCardRateLimit(ctx?.from?.id)) {
            return ctx.answerCbQuery('⏳ وصلت للحد الأقصى (5 بطاقات في الساعة)، حاول لاحقاً.', { show_alert: true }).catch(() => {});
        }
        await ctx.answerCbQuery('🎨 جاري تصميم بطاقة التهنئة...').catch(() => {});
        const footerName = getEffectiveFooterName(ctx);
        const result = await generateAyahCard({
            title: tpl.title,
            mainText: tpl.text,
            footerName,
            themeKey: tpl.theme,
        });
        if (result?.success && result?.buffer) {
            await ctx.replyWithPhoto(
                { source: result.buffer, filename: `greeting_${ctx.match[1]}.jpeg` },
                { caption: `🎉 <b>${tpl.title}</b>\nتم التصميم عبر @maktbti_bot`, parse_mode: 'HTML' }
            );
        } else {
            await ctx.reply('⚠️ تعذر إنشاء البطاقة حالياً.');
        }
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

        const footerName = getEffectiveFooterName(ctx);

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
