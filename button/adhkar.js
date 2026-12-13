import fs from 'fs-extra';
import path from 'path';
import { saveChatFromCtx } from '../module/database_telegram.js';

const hisnmuslim = fs.readJsonSync(path.join(path.resolve(), './files/json/hisnmuslim.json'));

export default async (client, Markup) => {
    const but_1 = [Markup.button.callback('🔄', 'adhkar')];
    const but_2 = [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')];
    const button = Markup.inlineKeyboard([but_1, but_2]);

    client.action("adhkar", async (ctx) => {
        const random = hisnmuslim[Math.floor(Math.random() * hisnmuslim.length)];
        const random_arr = random?.array[Math.floor(Math.random() * random?.array.length)];
        let message = `<b>${random?.category} :</b>\n\n`;
        message += random_arr?.text;

        await saveChatFromCtx(ctx, client);

        await ctx.replyWithAudio(random_arr?.audio, {
            parse_mode: 'HTML',
            caption: message,
            reply_markup: button.reply_markup
        });
    });
};