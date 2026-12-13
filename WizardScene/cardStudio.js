import { Scenes, Markup } from 'telegraf';
import { findSurah } from '../button/quran_reader.js';
import { CARD_THEMES, checkCardRateLimit, generateAyahCard } from '../module/cardStudio.js';
import { getEffectiveFooterName } from '../module/userPrefs.js';

const backButton = Markup.inlineKeyboard([[Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')]]);

export default new Scenes.WizardScene(
    'card_studio',
    async (ctx) => {
        const message =
            '<b>🎨 استوديو تصميم البطاقات القرآنية</b>\n\n' +
            'أرسل:\n' +
            '• <b>سورة وآية:</b> مثل <code>البقرة 286</code> أو <code>2:255</code>\n' +
            '• <b>أو أي ذكر/عبارة إسلامية</b> تريد تحويلها لبطاقة (بحد أقصى 300 حرف):';
        await ctx.reply(message, { parse_mode: 'HTML', reply_markup: backButton.reply_markup });
        return ctx.wizard.next();
    },
    async (ctx, next) => {
        if (ctx.callbackQuery) {
            await ctx.scene.leave();
            return next();
        }
        const body = ctx?.message?.text?.trim();
        if (!body) return ctx.scene.enter('start');

        let title = '';
        let mainText = '';

        const colonMatch = body.match(/^(\d+)\s*[:\-]\s*(\d+)$/);
        if (colonMatch) {
            const sura = findSurah(colonMatch[1]);
            const verse = sura?.array_verses?.[0]?.find((v) => Number(v.id) === Number(colonMatch[2]));
            if (sura && verse) {
                title = `سورة ${sura.name} – الآية ${verse.id}`;
                mainText = `﴿ ${verse.ar} ﴾`;
            }
        }

        if (!mainText) {
            const parts = body.split(/\s+/);
            if (parts.length >= 2 && /^\d+$/.test(parts[parts.length - 1])) {
                const sura = findSurah(parts.slice(0, -1).join(' '));
                const verse = sura?.array_verses?.[0]?.find((v) => Number(v.id) === Number(parts[parts.length - 1]));
                if (sura && verse) {
                    title = `سورة ${sura.name} – الآية ${verse.id}`;
                    mainText = `﴿ ${verse.ar} ﴾`;
                }
            }
        }

        if (!mainText) {
            title = 'ذكر وفائدة';
            mainText = body.slice(0, 300);
        }

        ctx.wizard.state.cardData = { title, mainText };

        const entries = Object.entries(CARD_THEMES);
        const themeKeyboard = Markup.inlineKeyboard([
            [
                Markup.button.callback(entries[0][1].label, `studio_theme_${entries[0][0]}`),
                Markup.button.callback(entries[1][1].label, `studio_theme_${entries[1][0]}`),
            ],
            [
                Markup.button.callback(entries[2][1].label, `studio_theme_${entries[2][0]}`),
                Markup.button.callback(entries[3][1].label, `studio_theme_${entries[3][0]}`),
            ],
            [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
        ]);

        await ctx.reply('<b>🎨 اختر القالب اللوني للبطاقة:</b>', {
            parse_mode: 'HTML',
            reply_markup: themeKeyboard.reply_markup,
        });
        return ctx.wizard.next();
    },
    async (ctx) => {
        const data = ctx?.callbackQuery?.data;
        if (!data || !data.startsWith('studio_theme_')) {
            return ctx.scene.enter('start');
        }

        const themeKey = data.replace('studio_theme_', '');
        if (!checkCardRateLimit(ctx?.from?.id)) {
            await ctx.answerCbQuery('⏳ وصلت للحد الأقصى (5 بطاقات في الساعة)، حاول لاحقاً.', { show_alert: true }).catch(() => {});
            return ctx.scene.leave();
        }

        await ctx.answerCbQuery('🎨 جاري تصميم البطاقة...').catch(() => {});
        const cardData = ctx.wizard.state.cardData;
        if (!cardData) return ctx.scene.leave();

        const footerName = getEffectiveFooterName(ctx);

        const result = await generateAyahCard({
            title: cardData.title,
            mainText: cardData.mainText,
            footerName,
            themeKey,
        });

        if (result?.success && result?.buffer) {
            await ctx.replyWithPhoto(
                { source: result.buffer, filename: 'maktbti_card.jpeg' },
                {
                    caption: `🎨 <b>${cardData.title}</b>\nتم التصميم عبر @maktbti_bot`,
                    parse_mode: 'HTML',
                    reply_markup: Markup.inlineKeyboard([
                        [Markup.button.callback('🎨 تصميم بطاقة جديدة', 'card_studio')],
                        [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
                    ]).reply_markup,
                }
            );
        } else {
            await ctx.reply('⚠️ تعذر إنشاء البطاقة حالياً، حاول مرة أخرى لاحقاً.');
        }

        return ctx.scene.leave();
    }
);
