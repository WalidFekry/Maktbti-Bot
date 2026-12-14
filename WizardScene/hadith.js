import { Scenes, Markup } from 'telegraf';
import { formatHadith } from '../button/hadith.js';
import { getHadithsCount, getHadithById, searchHadiths } from '../module/hadithStore.js';

const backButtons = Markup.inlineKeyboard([
    [Markup.button.callback('📋 أقسام وفهرس الأحاديث', 'hadith_list')],
    [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
]);

export default new Scenes.WizardScene(
    'hadith',
    async (ctx) => {
        const total = getHadithsCount();
        const message =
            `<b>📜 البحث في مكتبة الأحاديث الصحيحة (${total} حديث)</b>\n\n` +
            `أرسل <b>رقم الحديث</b> (من <code>1</code> إلى <code>${total}</code>) أو <b>كلمة مفتاحية</b>\n` +
            `(مثل: <code>الصلاة</code>، <code>الصدقة</code>، <code>بر الوالدين</code>، <code>النية</code>، <code>التوبة</code>، <code>الحياء</code>):`;
        await ctx.reply(message, { parse_mode: 'HTML', reply_markup: backButtons.reply_markup });
        return ctx.wizard.next();
    },
    async (ctx, next) => {
        if (ctx.callbackQuery) {
            await ctx.scene.leave();
            return next();
        }
        const body = ctx?.message?.text?.trim();
        if (!body) return ctx.scene.enter('start');

        const total = getHadithsCount();
        if (/^\d+$/.test(body)) {
            const found = getHadithById(Number(body));
            if (found) {
                const { message, keyboard } = formatHadith(found, Markup);
                await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
                return ctx.wizard.selectStep(1);
            }
            await ctx.reply(`❌ لا يوجد حديث بهذا الرقم. أرسل رقماً بين 1 و ${total}.`, {
                reply_markup: backButtons.reply_markup,
            });
            return ctx.wizard.selectStep(1);
        }

        const matches = searchHadiths(body, 8);
        if (!matches.length) {
            await ctx.reply(`❌ لم يتم العثور على حديث مطابق. جرّب كلمة أخرى أو أرسل رقماً من 1 إلى ${total}.`, {
                reply_markup: backButtons.reply_markup,
            });
            return ctx.wizard.selectStep(1);
        }

        if (matches.length === 1) {
            const { message, keyboard } = formatHadith(matches[0], Markup);
            await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
            return ctx.wizard.selectStep(1);
        }

        const rows = matches.map((h) => [
            Markup.button.callback(`${h.id}- ${h.title}`.slice(0, 56), `hadith_id_${h.id}`),
        ]);
        rows.push([Markup.button.callback('📋 أقسام وفهرس الأحاديث', 'hadith_list')]);
        rows.push([Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')]);

        await ctx.reply(`🔍 نتائج البحث في الأحاديث الصحيحة (أول ${matches.length} نتائج):`, {
            parse_mode: 'HTML',
            reply_markup: Markup.inlineKeyboard(rows).reply_markup,
        });
        return ctx.wizard.selectStep(1);
    }
);
