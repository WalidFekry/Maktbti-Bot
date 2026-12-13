import fs from 'fs-extra';
import path from 'path';
import { saveChatFromCtx } from '../module/database_telegram.js';

const stories = fs.readJsonSync(path.join(path.resolve(), './files/json/stories.json'));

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
        [Markup.button.callback('📋 فهرس القصص', 'stories_list')],
        [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
    ]);

    return { message, keyboard };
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
        const rows = stories.map((s) => [Markup.button.callback(`${s.id}- ${s.title}`, `story_id_${s.id}`)]);
        rows.push([Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')]);

        await ctx.editMessageText('<b>📚 فهرس قصص الأنبياء والصحابة:</b>', {
            parse_mode: 'HTML',
            reply_markup: Markup.inlineKeyboard(rows).reply_markup,
        }).catch(() => {});
    });
}
