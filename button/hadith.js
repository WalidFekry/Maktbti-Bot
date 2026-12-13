import fs from 'fs-extra';
import path from 'path';
import { saveChatFromCtx } from '../module/database_telegram.js';

const nawawi = fs.readJsonSync(path.join(path.resolve(), './files/json/nawawi40.json'));

export function formatHadith(hadith, Markup) {
    let message = `<b>📜 الأربعون النووية – الحديث (${hadith.id}/${nawawi.length})</b>\n`;
    message += `<b>🏷️ ${hadith.title}</b>\n\n`;
    message += `عن ${hadith.narrator} قال: قال رسول الله ﷺ:\n`;
    message += `«${hadith.text}»\n\n`;
    message += `📚 <b>المصدر:</b> ${hadith.source}\n`;
    message += `💡 <b>الفائدة:</b> ${hadith.benefit}`;

    const prevId = hadith.id > 1 ? hadith.id - 1 : nawawi.length;
    const nextId = hadith.id < nawawi.length ? hadith.id + 1 : 1;

    const keyboard = Markup.inlineKeyboard([
        [
            Markup.button.callback('➡️ السابق', `hadith_id_${prevId}`),
            Markup.button.callback('🔄 عشوائي', 'hadith'),
            Markup.button.callback('التالي ⬅️', `hadith_id_${nextId}`),
        ],
        [
            Markup.button.callback('⭐ حفظ في المفضلة', `fav_hadith_${hadith.id}`),
            Markup.button.callback('🔍 بحث برقم (1-42)', 'hadith_search'),
        ],
        [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
    ]);

    return { message, keyboard };
}

export default async function hadithButton(client, Markup) {
    client.action('hadith', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const random = nawawi[Math.floor(Math.random() * nawawi.length)];
        const { message, keyboard } = formatHadith(random, Markup);
        await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
    });

    client.action(/^hadith_id_(\d+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const id = Number(ctx.match[1]);
        const found = nawawi.find((h) => h.id === id);
        if (!found) return;

        const { message, keyboard } = formatHadith(found, Markup);
        await ctx.editMessageText(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup }).catch(async () => {
            await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
        });
    });

    client.action('hadith_search', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await ctx.scene.enter('hadith');
    });
}
