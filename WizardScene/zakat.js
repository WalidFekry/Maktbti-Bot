import { Scenes, Markup } from 'telegraf';

const backButton = Markup.inlineKeyboard([[Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')]]);

function parseNumber(text) {
    if (!text) return NaN;
    const normalized = text
        .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
        .replace(/[,،\s]/g, '');
    return Number(normalized);
}

export default new Scenes.WizardScene(
    'zakat',
    async (ctx) => {
        const message =
            '<b>💰 حاسبة الزكاة الشرعية (زكاة المال)</b>\n\n' +
            'أرسل <b>إجمالي المبلغ المدّخر</b> الذي حال عليه الحول (بالأرقام فقط، مثل: <code>150000</code>):';
        await ctx.reply(message, { parse_mode: 'HTML', reply_markup: backButton.reply_markup });
        return ctx.wizard.next();
    },
    async (ctx, next) => {
        if (ctx.callbackQuery) {
            await ctx.scene.leave();
            return next();
        }

        const amount = parseNumber(ctx?.message?.text);
        if (!Number.isFinite(amount) || amount <= 0) {
            await ctx.reply('❌ يرجى إدخال رقم صحيح أكبر من الصفر (مثل: <code>100000</code>):', {
                parse_mode: 'HTML',
                reply_markup: backButton.reply_markup,
            });
            return ctx.wizard.selectStep(1);
        }

        ctx.wizard.state.amount = amount;

        const keyboard = Markup.inlineKeyboard([
            [Markup.button.callback('⚡ حساب 2.5% مباشرة (بدون فحص النصاب)', 'zakat_skip_gold')],
            [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
        ]);

        await ctx.reply(
            '📌 أرسل الآن <b>سعر جرام الذهب عيار 24</b> في بلدك (لحساب النصاب = 85 جرام ذهب)، أو اضغط الحساب المباشر:',
            { parse_mode: 'HTML', reply_markup: keyboard.reply_markup }
        );
        return ctx.wizard.next();
    },
    async (ctx, next) => {
        const amount = ctx.wizard.state.amount;
        const doneKeyboard = Markup.inlineKeyboard([
            [Markup.button.callback('📅 احفظ اليوم كتذكير لحَول زكاتي (هجري)', 'zakat_save_hawl')],
            [Markup.button.callback('🔄 حساب مبلغ آخر', 'zakat')],
            [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
        ]);

        if (ctx.callbackQuery?.data === 'zakat_skip_gold') {
            await ctx.answerCbQuery().catch(() => {});
            const zakatDue = amount * 0.025;
            const message =
                `<b>💰 نتيجة حساب الزكاة</b>\n\n` +
                `💵 المبلغ المدخل: <b>${amount.toLocaleString('en-US')}</b>\n` +
                `✅ قيمة الزكاة الواجبة (2.5%): <b>${zakatDue.toLocaleString('en-US', { maximumFractionDigits: 2 })}</b>\n\n` +
                `<i>⚠️ تنبيه: تجب الزكاة بشرط بلوغ النصاب (ما يعادل 85 جرام ذهب عيار 24) ومرور حول هجري كامل.</i>`;
            await ctx.reply(message, { parse_mode: 'HTML', reply_markup: doneKeyboard.reply_markup });
            return ctx.scene.leave();
        }

        if (ctx.callbackQuery) {
            await ctx.scene.leave();
            return next();
        }

        const goldPrice = parseNumber(ctx?.message?.text);
        if (!Number.isFinite(goldPrice) || goldPrice <= 0) {
            await ctx.reply('❌ يرجى إدخال سعر جرام الذهب كرقم صحيح أكبر من الصفر:');
            return ctx.wizard.selectStep(2);
        }

        const nisab = 85 * goldPrice;
        const zakatDue = amount * 0.025;

        let message =
            `<b>💰 نتيجة حساب الزكاة</b>\n\n` +
            `💵 المبلغ المدخل: <b>${amount.toLocaleString('en-US')}</b>\n` +
            `⚖️ قيمة النصاب (85 جم ذهب): <b>${nisab.toLocaleString('en-US', { maximumFractionDigits: 2 })}</b>\n\n`;

        if (amount >= nisab) {
            message +=
                `✅ <b>بلغ المال النصاب!</b>\n` +
                `💎 قيمة الزكاة الواجبة (2.5%): <b>${zakatDue.toLocaleString('en-US', { maximumFractionDigits: 2 })}</b>\n\n` +
                `<i>تقبّل الله منكم وبارك في أموالكم 🌿</i>`;
        } else {
            message +=
                `ℹ️ <b>المبلغ أقل من النصاب حالياً</b>، فلا تجب فيه الزكاة الشرعية (ويُستحب التصدق بما تيسر).`;
        }

        await ctx.reply(message, { parse_mode: 'HTML', reply_markup: doneKeyboard.reply_markup });
        return ctx.scene.leave();
    }
);
