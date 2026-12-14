import { Scenes, Markup } from 'telegraf';
import { getStoriesCount, getStoryById, renderStory, searchStories } from '../button/stories.js';

const backButtons = Markup.inlineKeyboard([
    [Markup.button.callback('📋 أقسام وفهرس القصص', 'stories_list')],
    [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
]);

export default new Scenes.WizardScene(
    'stories_search',
    async (ctx) => {
        const total = getStoriesCount();
        const message =
            `<b>🔍 البحث في مكتبة القصص الإسلامية (${total} قصة موثقة)</b>\n\n` +
            `أرسل كلمة أو موضوعاً للبحث (مثل: <code>الصبر</code>، <code>بر الوالدين</code>، <code>التوبة</code>، <code>عمر</code>، <code>موسى</code>)\n` +
            `أو أرسل رقم القصة مباشرة من <code>1</code> إلى <code>${total}</code>:`;
        await ctx.reply(message, { parse_mode: 'HTML', reply_markup: backButtons.reply_markup });
        return ctx.wizard.next();
    },
    async (ctx, next) => {
        if (ctx.callbackQuery) {
            await ctx.scene.leave();
            return next();
        }
        const body = ctx?.message?.text?.trim();
        if (!body) return ctx.scene.enter('start');

        if (/^\d+$/.test(body)) {
            const story = getStoryById(Number(body));
            if (story) {
                const { message, keyboard } = renderStory(story, Markup);
                await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
                return ctx.wizard.selectStep(1);
            }
            await ctx.reply(`❌ لا توجد قصة بهذا الرقم. اختر رقماً بين 1 و ${getStoriesCount()}.`, {
                reply_markup: backButtons.reply_markup,
            });
            return ctx.wizard.selectStep(1);
        }

        const matches = searchStories(body, 8);
        if (!matches.length) {
            await ctx.reply('❌ لم يتم العثور على قصة مطابقة. جرّب كلمة أبسط أو مختلفة.', {
                reply_markup: backButtons.reply_markup,
            });
            return ctx.wizard.selectStep(1);
        }

        const rows = matches.map((s) => [
            Markup.button.callback(`${s.id}- ${s.title}`.slice(0, 56), `story_id_${s.id}`),
        ]);
        rows.push([Markup.button.callback('📋 أقسام وفهرس القصص', 'stories_list')]);
        rows.push([Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')]);

        await ctx.reply(`📚 نتائج البحث في مكتبة القصص (أول ${matches.length} نتائج):`, {
            parse_mode: 'HTML',
            reply_markup: Markup.inlineKeyboard(rows).reply_markup,
        });
        return ctx.wizard.selectStep(1);
    }
);
