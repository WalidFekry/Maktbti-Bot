import fs from 'fs-extra';
import path from 'path';
import { saveChatFromCtx } from '../module/database_telegram.js';

const albitaqat = fs.readJsonSync(path.join(path.resolve(), './files/json/albitaqat.json'));

function formatField(val) {
    if (!val) return '';
    return Array.isArray(val) ? val.join('\n') : String(val);
}

export function renderSurahOverview(suraNo, Markup) {
    const item = albitaqat.find((s) => Number(s.id) === Number(suraNo));
    if (!item) return null;

    const prevId = item.id > 1 ? item.id - 1 : 114;
    const nextId = item.id < 114 ? item.id + 1 : 1;

    let message = `<b>📌 مقاصد وتعريف سورة ${item.surah} (${item.id}/114)</b>\n\n`;
    if (item.ayaatiha) message += `• <b>آياتها:</b> ${formatField(item.ayaatiha)}\n`;
    if (item.maeni_asamuha) message += `• <b>معنى اسمها:</b> ${formatField(item.maeni_asamuha)}\n`;
    if (item.sabab_tasmiatiha) message += `• <b>سبب تسميتها:</b> ${formatField(item.sabab_tasmiatiha)}\n`;
    if (item.maqsiduha_aleamu) message += `\n🎯 <b>المقصد العام:</b>\n${formatField(item.maqsiduha_aleamu)}\n`;
    if (item.fadluha) message += `\n🌿 <b>فضلها:</b>\n${formatField(item.fadluha)}\n`;

    const keyboard = Markup.inlineKeyboard([
        [
            Markup.button.callback('➡️ السورة السابقة', `surah_ov_${prevId}`),
            Markup.button.callback('🔄 عشوائي', 'surah_overview'),
            Markup.button.callback('السورة التالية ⬅️', `surah_ov_${nextId}`),
        ],
        [Markup.button.callback(`📖 قراءة سورة ${item.surah}`, `qread_p_${item.id}_1`)],
        [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
    ]);

    return { message: message.slice(0, 4090), keyboard };
}

export default async function surahOverviewButton(client, Markup) {
    client.action('surah_overview', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const randomId = Math.floor(Math.random() * 114) + 1;
        const view = renderSurahOverview(randomId, Markup);
        if (!view) return;
        await ctx.reply(view.message, { parse_mode: 'HTML', reply_markup: view.keyboard.reply_markup });
    });

    client.action(/^surah_ov_(\d+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const view = renderSurahOverview(Number(ctx.match[1]), Markup);
        if (!view) return;
        await ctx.editMessageText(view.message, { parse_mode: 'HTML', reply_markup: view.keyboard.reply_markup }).catch(async () => {
            await ctx.reply(view.message, { parse_mode: 'HTML', reply_markup: view.keyboard.reply_markup });
        });
    });
}
