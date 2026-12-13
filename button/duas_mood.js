import fs from 'fs-extra';
import path from 'path';
import { saveChatFromCtx } from '../module/database_telegram.js';
import { checkCardRateLimit, generateAyahCard } from '../module/cardStudio.js';

const moods = fs.readJsonSync(path.join(path.resolve(), './files/json/duas_mood.json'));

function buildMoodMenu(Markup) {
    const rows = [];
    for (let i = 0; i < moods.length; i += 2) {
        const pair = [Markup.button.callback(moods[i].label, `mood_${moods[i].key}`)];
        if (moods[i + 1]) {
            pair.push(Markup.button.callback(moods[i + 1].label, `mood_${moods[i + 1].key}`));
        }
        rows.push(pair);
    }
    rows.push([Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')]);
    return Markup.inlineKeyboard(rows);
}

export default async function duasMoodButton(client, Markup) {
    const menuKeyboard = buildMoodMenu(Markup);

    client.action('duas_mood', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const text =
            '<b>🤲 أدعية مأثورة حسب حالتك ومناسبتك</b>\n\n' +
            'اختر ما يناسب شعورك أو مناسبتك الآن لتظهر لك أدعية صحيحة من القرآن والسنة:';
        await ctx.reply(text, { parse_mode: 'HTML', reply_markup: menuKeyboard.reply_markup });
    });

    client.action(/^mood_([a-z]+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const mood = moods.find((m) => m.key === ctx.match[1]);
        if (!mood) return;

        let message = `<b>🤲 أدعية ${mood.label}</b>\n\n`;
        mood.duas.forEach((d, i) => {
            message += `<b>${i + 1})</b> «${d.text}»\n📌 <i>${d.source}</i>\n\n`;
        });

        const keyboard = Markup.inlineKeyboard([
            [Markup.button.callback('🎨 تصميم بطاقة لأول دعاء', `mood_card_${mood.key}_0`)],
            [Markup.button.callback('🔙 اختيار حالة أخرى', 'duas_mood')],
            [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
        ]);

        await ctx.editMessageText(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup }).catch(async () => {
            await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
        });
    });

    client.action(/^mood_card_([a-z]+)_(\d+)$/, async (ctx) => {
        const mood = moods.find((m) => m.key === ctx.match[1]);
        const dua = mood?.duas?.[Number(ctx.match[2])];
        if (!mood || !dua) return;

        if (!checkCardRateLimit(ctx?.from?.id)) {
            return ctx.answerCbQuery('⏳ وصلت للحد الأقصى (5 بطاقات في الساعة)، حاول لاحقاً.', { show_alert: true }).catch(() => {});
        }

        await ctx.answerCbQuery('🎨 جاري تصميم بطاقة الدعاء...').catch(() => {});
        const footerName = ctx?.chat?.username
            ? `@${ctx.chat.username}`
            : ctx?.chat?.first_name ?? ctx?.chat?.title ?? '';

        const result = await generateAyahCard({
            title: `دعاء ${mood.label.replace(/^[^\u0600-\u06FF]+/, '')}`,
            mainText: dua.text,
            footerName,
            themeKey: 'midnight',
        });

        if (result?.success && result?.buffer) {
            await ctx.replyWithPhoto(
                { source: result.buffer, filename: `dua_${mood.key}.jpeg` },
                {
                    caption: `🤲 <b>${mood.label}</b>\n📌 ${dua.source}\n@maktbti_bot`,
                    parse_mode: 'HTML',
                }
            );
        } else {
            await ctx.reply('⚠️ تعذر إنشاء البطاقة حالياً.');
        }
    });
}
