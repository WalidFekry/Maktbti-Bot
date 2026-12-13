import { saveChatFromCtx } from '../module/database_telegram.js';

export default async function share(client, Markup) {
    client.command("share", async (ctx) => {
        const but_1 = [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')];
        const button = Markup.inlineKeyboard([but_1]);
        let message = '- <b>#مشاركة_بوت_مكتبتي 🤖</b> \n\n';
        message += '▪️ انشروا البوت بينكم فالدال على الخير كفاعله ❤️ \n';
        message += 'رابط البوت: https://t.me/maktbti_bot';

        await saveChatFromCtx(ctx, client);

        await ctx.reply(message, {
            parse_mode: 'HTML',
            reply_markup: button.reply_markup,
            disable_web_page_preview: true,
        });
    });
}