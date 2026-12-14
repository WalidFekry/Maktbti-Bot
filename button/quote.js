import axios from 'axios';
import crypto from 'node:crypto';
import { saveChatFromCtx } from '../module/database_telegram.js';
import escapeHtml from '../module/escapeHtml.js';
import { checkCardRateLimit, generateAyahCard } from '../module/cardStudio.js';
import { getEffectiveFooterName } from '../module/userPrefs.js';

const quoteCache = new Map();
const MAX_QUOTE_CACHE = 300;

function storeQuote(text) {
    const id = crypto.randomBytes(4).toString('hex');
    if (quoteCache.size >= MAX_QUOTE_CACHE) {
        const oldest = quoteCache.keys().next().value;
        quoteCache.delete(oldest);
    }
    quoteCache.set(id, text);
    return id;
}

export default async function quoteButton(client, Markup) {
    const fallbackKeyboard = Markup.inlineKeyboard([
        [
            Markup.button.callback('🔄 اقتباس آخر', 'quote'),
            Markup.button.callback('🎨 استوديو البطاقات', 'card_studio'),
        ],
        [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
    ]);

    client.action('quote', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        try {
            const response = await axios.get(
                'https://post.walid-fekry.com/post_quotes.php?mode=random',
                { timeout: 10000 }
            );

            const rawTitle = response.data?.post?.[0]?.title;
            const title = typeof rawTitle === 'string' ? rawTitle.trim() : '';
            if (!title) {
                throw new Error('No quote returned from API');
            }

            await saveChatFromCtx(ctx, client);
            const qId = storeQuote(title);

            const keyboard = Markup.inlineKeyboard([
                [
                    Markup.button.callback('🔄 اقتباس آخر', 'quote'),
                    Markup.button.callback('🎨 بطاقة لهذا الاقتباس', `quote_card_${qId}`),
                ],
                [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
            ]);

            const message = `${escapeHtml(title)}\n\n#بوت_مكتبتي | @maktbti_bot`;
            await ctx.reply(message, {
                parse_mode: 'HTML',
                reply_markup: keyboard.reply_markup,
            });
        } catch (error) {
            console.error('Error while fetching quote:', error?.message || error);
            await ctx.reply(
                'عذرًا، حصل خطأ أثناء جلب الاقتباس 😔\nحاول مرة أخرى بالضغط على زر 🔄',
                { reply_markup: fallbackKeyboard.reply_markup }
            );
        }
    });

    client.action(/^quote_card_([a-f0-9]+)$/, async (ctx) => {
        const quoteText = quoteCache.get(ctx.match[1]);
        if (!quoteText) {
            return ctx.answerCbQuery('⏳ انتهت صلاحية هذا الاقتباس، اضغط 🔄 لاقتباس جديد.', { show_alert: true }).catch(() => {});
        }
        if (!checkCardRateLimit(ctx?.from?.id)) {
            return ctx.answerCbQuery('⏳ يمكنك تصميم 5 بطاقات كحد أقصى في الساعة. حاول لاحقاً.', { show_alert: true }).catch(() => {});
        }
        await ctx.answerCbQuery('🎨 جاري تصميم بطاقة الاقتباس...').catch(() => {});
        try {
            const result = await generateAyahCard({
                title: 'اقتباس إيماني',
                mainText: quoteText,
                footerName: getEffectiveFooterName(ctx),
                themeKey: 'midnight',
            });
            if (!result?.success || !result?.buffer) {
                throw new Error('Quote card generation failed');
            }
            await ctx.replyWithPhoto(
                { source: result.buffer, filename: 'quote_card.jpeg' },
                {
                    caption: '🎨 بطاقة اقتباس من بوت مكتبتي 🌿\n#بوت_مكتبتي | @maktbti_bot',
                    parse_mode: 'HTML',
                    reply_markup: fallbackKeyboard.reply_markup,
                }
            );
        } catch (err) {
            console.error('❌ Quote card error:', err?.message || err);
            await ctx.reply('⚠️ تعذر تصميم البطاقة الآن، حاول مرة أخرى لاحقاً.');
        }
    });
}
