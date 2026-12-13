import { saveChatFromCtx } from '../module/database_telegram.js';
import get_database_telegram from '../module/get_database_telegram.js';
import escapeHtml from '../module/escapeHtml.js';
import createStartKeyboard from '../module/startMenu.js';

export default async function start(client, Markup) {
    client.start(async (ctx) => {
        const username_chat = ctx?.chat?.username;
        const name_chat = ctx?.chat?.first_name ?? ctx?.chat?.last_name ?? ctx?.chat?.title;
        const name_bot = ctx?.botInfo?.first_name;
        const message_id = ctx?.message?.message_id;
        const [getUserAll, getSupergroup, getChannel] = await Promise.all([
            get_database_telegram("all"),
            get_database_telegram("supergroup"),
            get_database_telegram("channel"),
        ]);
        const safeDisplayName = escapeHtml(name_chat ? name_chat : `@${username_chat}`);
        const safeBotName = escapeHtml(name_bot);
        let message = `مرحباً بك يا ${safeDisplayName} في  ${safeBotName} 👋 \n\n`
        message += 'يقدم هذا البوت العديد من الخدمات التي يحتاجها المسلم في يومه 🌸\n\n'
        message += '1- القرآن الكريم 📖 \n'
        message += '2- الأذكار 📿 \n'
        message += '3- فيديوهات قرآن عشوائية 🎥 \n'
        message += '4- صورة عشوائية 🖼️ \n'
        message += '5- أسماء الله الحسنى ✨ \n'
        message += '6- بطاقات القرآن 🎴 \n'
        message += '7- حصن المسلم 🏰 \n'
        message += '8- آية وتفسير 🌾 \n'
        message += '9- فتاوى ابن باز رحمه الله 🔊 \n'
        message += '10- اسئلة دينية ⁉️ \n'
        message += '11- التاريخ الهجري 📅 \n'
        message += '12- الرقية الشرعية🌸\n\n'
        message += 'إحصائيات البوت ⚡\n\n'
        message += `عدد المحادثات : ${getUserAll.length}\n`
        message += `عدد المجموعات : ${getSupergroup.length}\n`
        message += `عدد القنوات : ${getChannel.length}\n\n`
        message += 'صلاحيات البوت ⚠️\n\n'
        message += '- .المجموعات: اذا كانت المجموعة عامة ومسموح فيها بالكتابة لا يحتاج البوت الى صلاحيات اما اذا كانت المجموعة مقيدة يجب ان يمتلك البوت صلاحية الكتابة\n\n'
        message += '- .القنوات: يجب ان يكون البوت مشرف ويمتلك صلاحية الكتابة\n\n'
        message += 'لتفعيل النشر التلقائي ارسل كلمة "تفعيل" ✅\n'
        message += 'لإيقاف النشر التلقائي ارسل كلمة "تعطيل" 🚫\n \n'
        message += 'قم بالتنقل بين الخدمات بالضغط على الازرار التي بالأسفل 🔘 ⬇️'

        await saveChatFromCtx(ctx, client, { EditPermissions: true });

        const button = createStartKeyboard(Markup);

        await ctx.reply(message, { parse_mode: 'HTML', reply_markup: button.reply_markup, reply_to_message_id: message_id });
    });
}