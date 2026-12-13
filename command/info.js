import { saveChatFromCtx } from '../module/database_telegram.js';

export default async function info(client, Markup) {
    client.command("info", async (ctx) => {
        const but_1 = [Markup.button.url('جروب البوت 🌿', 'https://t.me/appmaktbti'), Markup.button.url('قناة البوت 🌿', 'https://t.me/app_maktbti')];
        const but_2 = [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')];
        const button = Markup.inlineKeyboard([but_1, but_2]);
        let message = '- <b>#حول_بوت_مكتبتي 🤖</b> \n\n';
        message += '- هو بوت إسلامي يقدم العديد من الخدمات التي يحتاجها المسلم في يومه 💙\n\n';
        message += `- يمكن المساهمة في تطوير البوت او الابلاغ عن المشاكل او طلب مميزات جديدة عبر مراسلتي على <b><a href="https://t.me/walid_fekry">الخاص 📥</a></b>`;

        await saveChatFromCtx(ctx, client);

        await ctx.reply(message, {
            parse_mode: 'HTML',
            reply_markup: button.reply_markup,
            disable_web_page_preview: true,
        });
    });
}