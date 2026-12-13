import fs from 'fs-extra';
import path from 'path';
import { Scenes, Markup } from 'telegraf';
import normalizeArabic from '../module/arabicNormalize.js';
import { formatHadith } from '../button/hadith.js';

const nawawi = fs.readJsonSync(path.join(path.resolve(), './files/json/nawawi40.json'));
const backButton = Markup.inlineKeyboard([[Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')]]);

export default new Scenes.WizardScene(
    'hadith',
    async (ctx) => {
        const message =
            '<b>📜 البحث في الأربعين النووية</b>\n\n' +
            'أرسل <b>رقم الحديث</b> (من 1 إلى 42) أو <b>كلمة مفتاحية</b> (مثل: النية، الصدقة، الغضب، الأخوة):';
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

        const num = Number(body);
        if (Number.isInteger(num) && num >= 1 && num <= nawawi.length) {
            const found = nawawi.find((h) => h.id === num);
            const { message, keyboard } = formatHadith(found, Markup);
            await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
            return ctx.wizard.selectStep(1);
        }

        const query = normalizeArabic(body);
        const matches = nawawi.filter((h) =>
            normalizeArabic(`${h.title} ${h.text} ${h.narrator} ${h.benefit}`).includes(query)
        );

        if (!matches.length) {
            await ctx.reply('❌ لم يتم العثور على حديث مطابق. جرّب كلمة أخرى أو أرسل رقماً من 1 إلى 42.', {
                reply_markup: backButton.reply_markup,
            });
            return ctx.wizard.selectStep(1);
        }

        if (matches.length === 1) {
            const { message, keyboard } = formatHadith(matches[0], Markup);
            await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
            return ctx.wizard.selectStep(1);
        }

        const rows = matches.slice(0, 8).map((h) => [
            Markup.button.callback(`${h.id}- ${h.title}`, `hadith_id_${h.id}`),
        ]);
        rows.push([Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')]);

        await ctx.reply(`🔍 تم العثور على <b>${matches.length}</b> أحاديث مطابقة، اختر أحدها:`, {
            parse_mode: 'HTML',
            reply_markup: Markup.inlineKeyboard(rows).reply_markup,
        });
        return ctx.wizard.selectStep(1);
    }
);
