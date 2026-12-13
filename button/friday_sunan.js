import fs from 'fs-extra';
import path from 'path';
import { saveChatFromCtx } from '../module/database_telegram.js';
import { readChatRecord } from '../module/userPrefs.js';

const mp3quran = fs.readJsonSync(path.join(path.resolve(), './files/json/mp3quran.json'));

export default async function fridaySunanButton(client, Markup) {
    client.action('friday_sunan', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);

        const record = readChatRecord(ctx?.chat?.id);
        const preferredId = record?.favorites?.readerId;
        const preferredReader = preferredId ? mp3quran.find((r) => Number(r.id) === Number(preferredId)) : null;
        const selectedReader = preferredReader || mp3quran[Math.floor(Math.random() * mp3quran.length)];
        const kahf = selectedReader?.audio?.find((a) => String(a.id) === '18');

        let message =
            '🕌 <b>سنن يوم الجمعة وسورة الكهف</b>\n\n' +
            '1️⃣ <b>قراءة سورة الكهف:</b> «مَنْ قَرَأَ سُورَةَ الكَهْفِ فِي يَوْمِ الجُمُعَةِ أَضَاءَ لَهُ مِنَ النُّورِ مَا بَيْنَ الجُمُعَتَيْنِ».\n' +
            '2️⃣ <b>الإكثار من الصلاة على النبي ﷺ:</b> اللهم صلِّ وسلِّم وبارك على نبينا محمد.\n' +
            '3️⃣ <b>الغُسل والتطيّب ولبس أحسن الثياب والتبكير للصلاة.</b>\n' +
            '4️⃣ <b>تحرّي ساعة الاستجابة</b> آخر ساعة بعد العصر قبل المغرب.\n';

        if (kahf?.link) {
            message += `\n🎧 <b>تلاوة سورة الكهف</b> بصوت القارئ ${selectedReader.name}${preferredReader ? ' (قارئك المفضل ⭐)' : ''}:\n${kahf.link}`;
        }

        const keyboard = Markup.inlineKeyboard([
            [
                Markup.button.callback('📖 قراءة سورة الكهف', 'qread_p_18_1'),
                Markup.button.callback('🔄 قارئ آخر', 'friday_sunan'),
            ],
            [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
        ]);

        await ctx.reply(message, {
            parse_mode: 'HTML',
            reply_markup: keyboard.reply_markup,
            disable_web_page_preview: true,
        });
    });
}
