import path from 'path';
import { saveChatFromCtx } from '../module/database_telegram.js';
import tafseerMouaser from '../module/tafseerMouaser/index.js';


export default async (client, Markup) => {

    client.action("tafseer", async (ctx) => {

        const __dirname = path.resolve();
        const TFSMouaser = await tafseerMouaser(path.join(__dirname, './tafseerMouaser.jpeg')).catch(e => console.log(e));
        if (!TFSMouaser?.buffer) return;
        const but_1 = TFSMouaser?.suraID && TFSMouaser?.ayahID
            ? [
                Markup.button.callback('🔄 آية أخرى', 'tafseer'),
                Markup.button.callback('📚 تفسير ابن كثير (مُفصّل)', `dtfs_ik_${TFSMouaser.suraID}_${TFSMouaser.ayahID}_0`),
            ]
            : [Markup.button.callback('🔄', 'tafseer')];
        const but_2 = [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')];
        const button = Markup.inlineKeyboard([but_1, but_2]);
        let message = `ـ ❁ …\n\n\nسورة <b>${TFSMouaser?.sura}</b> الآية: ${TFSMouaser?.ayahID}\n\n`
        message += `<b>${TFSMouaser?.ayah}</b>\n\n`
        message += `${TFSMouaser?.tafseer}`

        await saveChatFromCtx(ctx, client);

        if (TFSMouaser?.buffer) {

            await ctx.replyWithPhoto({ source: TFSMouaser?.buffer, filename: `سورة ${TFSMouaser?.sura} الآية: ${TFSMouaser?.ayahID}.jpeg` }, {
                parse_mode: 'HTML',
                caption: message,
                reply_markup: button.reply_markup
            });

        }
    });
}