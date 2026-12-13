import fs from 'fs-extra';
import path from 'path';
import { saveChatFromCtx } from '../module/database_telegram.js';

const stories = fs.readJsonSync(path.join(path.resolve(), './files/json/stories.json'));

const CATEGORIES = [
    { key: 'prophets', name: 'قصص الأنبياء', label: '🕌 قصص الأنبياء (25)' },
    { key: 'sahaba', name: 'قصص الصحابة', label: '⚔️ قصص الصحابة (20)' },
    { key: 'sahabiyat', name: 'قصص الصحابيات', label: '🌸 قصص الصحابيات (8)' },
    { key: 'quran', name: 'قصص القرآن والتابعين', label: '📖 قصص القرآن والتابعين (12)' },
];

const STORIES_PER_PAGE = 8;

function renderStory(story, Markup) {
    const prevId = story.id > 1 ? story.id - 1 : stories.length;
    const nextId = story.id < stories.length ? story.id + 1 : 1;

    const message =
        `<b>📚 ${story.category} (${story.id}/${stories.length})</b>\n` +
        `<b>🏷️ ${story.title}</b>\n\n` +
        `${story.body}\n\n` +
        `💡 <b>العبرة المستفادة:</b>\n${story.lesson}`;

    const keyboard = Markup.inlineKeyboard([
        [
            Markup.button.callback('➡️ السابقة', `story_id_${prevId}`),
            Markup.button.callback('🔄 عشوائية', 'stories'),
            Markup.button.callback('التالية ⬅️', `story_id_${nextId}`),
        ],
        [Markup.button.callback('📋 أقسام وفهرس القصص', 'stories_list')],
        [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
    ]);

    return { message, keyboard };
}

function renderCategoryPage(catKey, page, Markup) {
    const cat = CATEGORIES.find((c) => c.key === catKey) || CATEGORIES[0];
    const items = stories.filter((s) => s.category === cat.name);
    const totalPages = Math.max(1, Math.ceil(items.length / STORIES_PER_PAGE));
    const safePage = Math.max(1, Math.min(page, totalPages));
    const slice = items.slice((safePage - 1) * STORIES_PER_PAGE, safePage * STORIES_PER_PAGE);

    const rows = slice.map((s) => [Markup.button.callback(`${s.id}- ${s.title}`, `story_id_${s.id}`)]);

    const nav = [];
    if (safePage > 1) nav.push(Markup.button.callback('➡️ السابق', `stories_cat_${cat.key}_${safePage - 1}`));
    if (safePage < totalPages) nav.push(Markup.button.callback('التالي ⬅️', `stories_cat_${cat.key}_${safePage + 1}`));
    if (nav.length) rows.push(nav);

    rows.push([Markup.button.callback('🔙 جميع أقسام القصص', 'stories_list')]);
    rows.push([Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')]);

    return {
        message: `<b>${cat.label}</b> — صفحة ${safePage}/${totalPages}\nاختر القصة لقراءتها:`,
        keyboard: Markup.inlineKeyboard(rows),
    };
}

export default async function storiesButton(client, Markup) {
    client.action('stories', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const random = stories[Math.floor(Math.random() * stories.length)];
        const { message, keyboard } = renderStory(random, Markup);
        await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
    });

    client.action(/^story_id_(\d+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const story = stories.find((s) => s.id === Number(ctx.match[1]));
        if (!story) return;

        const { message, keyboard } = renderStory(story, Markup);
        await ctx.editMessageText(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup }).catch(async () => {
            await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
        });
    });

    client.action('stories_list', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const rows = CATEGORIES.map((c) => [Markup.button.callback(c.label, `stories_cat_${c.key}_1`)]);
        rows.push([Markup.button.callback('🎲 قصة عشوائية', 'stories')]);
        rows.push([Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')]);

        const text = `<b>📚 مكتبة القصص الإسلامية (${stories.length} قصة موثقة)</b>\n\nاختر القسم الذي تريد تصفحه:`;
        await ctx.editMessageText(text, {
            parse_mode: 'HTML',
            reply_markup: Markup.inlineKeyboard(rows).reply_markup,
        }).catch(async () => {
            await ctx.reply(text, { parse_mode: 'HTML', reply_markup: Markup.inlineKeyboard(rows).reply_markup });
        });
    });

    client.action(/^stories_cat_([a-z]+)_(\d+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const { message, keyboard } = renderCategoryPage(ctx.match[1], Number(ctx.match[2]), Markup);
        await ctx.editMessageText(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup }).catch(async () => {
            await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
        });
    });
}
