import fs from 'fs-extra';
import path from 'path';
import { saveChatFromCtx } from '../module/database_telegram.js';

const photo = fs.readJsonSync(path.join(path.resolve(), './files/json/photo.json'));

export default async (client, Markup) => {
    const but_1 = [Markup.button.callback('🔄', 'photo')];
    const but_2 = [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')];
    const button = Markup.inlineKeyboard([but_1, but_2]);

    client.action("photo", async (ctx) => {
        const random = photo[Math.floor(Math.random() * photo.length)];

        await saveChatFromCtx(ctx, client);

        await ctx.replyWithPhoto({ url: random }, {
            reply_markup: button.reply_markup
        });
    });
};