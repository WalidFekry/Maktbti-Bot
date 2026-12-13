import axios from 'axios';
import { saveChatFromCtx } from '../module/database_telegram.js';
import escapeHtml from '../module/escapeHtml.js';

export default async function quoteButton(client, Markup) {
    const button = Markup.inlineKeyboard([
        [
            Markup.button.callback('🔄 اقتباس آخر', 'quote'),
            Markup.button.callback('🎨 صمّم بطاقة', 'card_studio'),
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

            const message = `${escapeHtml(title)}\n\n#بوت_مكتبتي | @maktbti_bot`;
            await ctx.reply(message, {
                parse_mode: 'HTML',
                reply_markup: button.reply_markup,
            });
        } catch (error) {
            console.error('Error while fetching quote:', error?.message || error);
            await ctx.reply(
                'عذرًا، حصل خطأ أثناء جلب الاقتباس 😔\nحاول مرة أخرى بالضغط على زر 🔄',
                { reply_markup: button.reply_markup }
            );
        }
    });
}
