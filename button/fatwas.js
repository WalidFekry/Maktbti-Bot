import fs from 'fs-extra';
import path from 'path';
import { saveChatFromCtx } from '../module/database_telegram.js';
import fatwas from '../module/fatwas/index.js';
import { getFatwaByRef } from '../WizardScene/fatwaSearch.js';
import escapeHtml from '../module/escapeHtml.js';


export default async (client, Markup) => {

    client.action("fatwas", async (ctx) => {

        const __dirname = path.resolve();
        const nameUser = ctx?.chat?.username ? `@${ctx?.chat?.username}` : ctx?.chat?.first_name ? ctx?.chat?.first_name : ctx?.chat?.last_name ? ctx?.chat?.last_name : ctx?.chat?.title;
        const resultFatwas = await fatwas(nameUser).catch(error => console.log(error));
        const but_1 = [Markup.button.callback('🔄', 'fatwas'), Markup.button.callback('🔍 بحث في الفتاوى', 'fatwas_search')];
        const but_2 = [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')];
        const button = Markup.inlineKeyboard([but_1, but_2]);
        let categories = []
        if (resultFatwas?.categories) {
            for (const item of resultFatwas?.categories) {
                categories.push(`#${item?.split(" ")?.join("_")}`)
            }
        }
        let message = '<b>فتاوى #ابن_باز رحمه الله</b>\n\n\n'
        message += `#${resultFatwas?.fatwas_title?.split(" ")?.join("_")}\n\n`
        message += `<b>س:</b> ${resultFatwas?.question}\n\n`
        message += `<b>${resultFatwas?.answer}</b>\n\n\n`
        message += categories;

        await saveChatFromCtx(ctx, client);

        if (resultFatwas?.buffer) {
            if (message.length >= 1024) {
                await ctx.reply(message?.slice(0, 4095), { parse_mode: 'HTML', reply_markup: button.reply_markup });
            }
            await ctx.replyWithPhoto({ source: resultFatwas?.buffer }, {
                caption: message.length >= 1024 ? undefined : message,
                parse_mode: 'HTML',
                reply_markup: message.length >= 1024 ? undefined : button.reply_markup
            });
        }

        if (resultFatwas?.audio) {
            const filename = `${resultFatwas?.fatwas_title?.split(" ")?.join("_")}_فتوى رقم_${resultFatwas?.id}.mp3`
            await ctx.replyWithAudio({ url: resultFatwas?.audio, filename: filename }, {
                parse_mode: 'HTML',
                caption: `<b>فتاوى #ابن_باز رحمه الله</b> \n\n${resultFatwas?.title}\n\n${categories}`,
            });
        }

        if (resultFatwas?.imagePath && fs.existsSync(path.join(__dirname, resultFatwas.imagePath))) {
            fs.removeSync(path.join(__dirname, resultFatwas.imagePath));
        }
        if (resultFatwas?.path && fs.existsSync(path.join(__dirname, resultFatwas.path))) {
            fs.removeSync(path.join(__dirname, resultFatwas.path));
        }

        if (!resultFatwas?.buffer && resultFatwas) {
            await ctx.reply(message?.slice(0, 4095), { parse_mode: 'HTML', reply_markup: button.reply_markup });
        }
    });

    client.action('fatwas_search', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await ctx.scene.enter('fatwa_search');
    });

    client.action(/^fatwa_view_(\d+)_(\d+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const f = getFatwaByRef(ctx.match[1], ctx.match[2]);
        if (!f) return;

        const button = Markup.inlineKeyboard([
            [Markup.button.callback('🔍 بحث جديد', 'fatwas_search'), Markup.button.callback('🔄 فتوى عشوائية', 'fatwas')],
            [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
        ]);

        let message = `<b>فتاوى #ابن_باز رحمه الله</b>\n`;
        message += `#${f.collectionName.split(' ').join('_')}\n\n`;
        message += `<b>🏷️ ${escapeHtml(f.title)}</b>\n\n`;
        message += `<b>س:</b> ${escapeHtml(f.question)}\n\n`;
        message += `<b>ج:</b> ${escapeHtml(f.answer)}`;
        if (f.link) message += `\n\n🔗 ${escapeHtml(f.link)}`;

        await ctx.reply(message.slice(0, 4095), {
            parse_mode: 'HTML',
            reply_markup: button.reply_markup,
            disable_web_page_preview: true,
        });

        if (f.audio) {
            await ctx.replyWithAudio(
                { url: f.audio, filename: `فتوى_${f.id}.mp3` },
                { parse_mode: 'HTML', caption: `<b>فتاوى #ابن_باز رحمه الله</b>\n\n${f.title}` }
            ).catch(() => {});
        }
    });
}