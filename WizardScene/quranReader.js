import { Scenes, Markup } from 'telegraf';
import { findSurah, renderSurahPage, renderVerseView, searchQuranVerses } from '../button/quran_reader.js';

const backButton = Markup.inlineKeyboard([[Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')]]);

export default new Scenes.WizardScene(
    'quran_reader',
    async (ctx) => {
        const message =
            '<b>📖 قراءة والبحث في القرآن الكريم</b>\n\n' +
            'يمكنك إرسال أي مما يلي:\n' +
            '• <b>سورة وآية:</b> مثل <code>البقرة 255</code> أو <code>2:255</code>\n' +
            '• <b>اسم سورة أو رقمها:</b> مثل <code>الكهف</code> أو <code>18</code>\n' +
            '• <b>كلمة للبحث في الآيات:</b> مثل <code>إن مع العسر</code>';
        await ctx.reply(message, { parse_mode: 'HTML', reply_markup: backButton.reply_markup });
        return ctx.wizard.next();
    },
    async (ctx, next) => {
        if (ctx.callbackQuery) {
            await ctx.scene.leave();
            return next();
        }
        const body = ctx?.message?.text?.trim();
        if (!body) return ctx.scene.enter('start');

        // 1) رقم سورة:آية مثل 2:255
        const colonMatch = body.match(/^(\d+)\s*[:\-]\s*(\d+)$/);
        if (colonMatch) {
            const view = renderVerseView(colonMatch[1], colonMatch[2], Markup);
            if (view) {
                await ctx.reply(view.message, { parse_mode: 'HTML', reply_markup: view.keyboard.reply_markup });
                return ctx.wizard.selectStep(1);
            }
        }

        // 2) اسم سورة + رقم آية مثل "البقرة 255"
        const parts = body.split(/\s+/);
        if (parts.length >= 2 && /^\d+$/.test(parts[parts.length - 1])) {
            const ayaNum = Number(parts[parts.length - 1]);
            const suraQuery = parts.slice(0, -1).join(' ');
            const sura = findSurah(suraQuery);
            if (sura) {
                const view = renderVerseView(sura.number, ayaNum, Markup);
                if (view) {
                    await ctx.reply(view.message, { parse_mode: 'HTML', reply_markup: view.keyboard.reply_markup });
                    return ctx.wizard.selectStep(1);
                }
            }
        }

        // 3) اسم سورة أو رقمها فقط
        const sura = findSurah(body);
        if (sura) {
            const view = renderSurahPage(sura.number, 1, Markup);
            if (view) {
                await ctx.reply(view.message, { parse_mode: 'HTML', reply_markup: view.keyboard.reply_markup });
                return ctx.wizard.selectStep(1);
            }
        }

        // 4) بحث نصي في الآيات
        const matches = searchQuranVerses(body, 8);
        if (!matches.length) {
            await ctx.reply('❌ لم يتم العثور على آية أو سورة مطابقة. جرّب كتابة اسم سورة أو <code>2:255</code> أو كلمة من آية.', {
                parse_mode: 'HTML',
                reply_markup: backButton.reply_markup,
            });
            return ctx.wizard.selectStep(1);
        }

        const rows = matches.map((m) => [
            Markup.button.callback(
                `${m.sura_name_ar.trim()} (${m.aya_no}): ${m.aya_text_emlaey.slice(0, 32)}…`,
                `qread_v_${m.sura_no}_${m.aya_no}`
            ),
        ]);
        rows.push([Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')]);

        await ctx.reply(`🔍 نتائج البحث في القرآن الكريم (أول ${matches.length} نتائج):`, {
            parse_mode: 'HTML',
            reply_markup: Markup.inlineKeyboard(rows).reply_markup,
        });
        return ctx.wizard.selectStep(1);
    }
);
