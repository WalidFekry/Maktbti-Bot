import fs from 'fs-extra';
import path from 'path';
import { saveChatFromCtx } from '../module/database_telegram.js';

const hisnmuslim = fs.readJsonSync(path.join(path.resolve(), './files/json/hisnmuslim.json'));

const ROUTINE_SETS = {
    1: { label: '☀️ أذكار الصباح والمساء', data: hisnmuslim.find((x) => x.id === 1)?.array || [] },
    2: { label: '🌙 أذكار النوم', data: hisnmuslim.find((x) => x.id === 2)?.array || [] },
    3: { label: '🌅 أذكار الاستيقاظ من النوم', data: hisnmuslim.find((x) => x.id === 3)?.array || [] },
};

function renderDhikrMessage(setId, index, remaining, Markup) {
    const set = ROUTINE_SETS[setId];
    const items = set.data;
    const item = items[index];
    const total = Number(item?.count) || 1;
    const done = total - remaining;

    let message = `<b>${set.label}</b> (${index + 1}/${items.length})\n\n`;
    message += `${item?.text}\n\n`;
    message += `🔁 التكرار المطلوب: <b>${total}</b> | المتبقي: <b>${remaining}</b>`;

    const buttons = [
        [Markup.button.callback(`📿 تم الذكر (${done}/${total})`, `adhkar_tap_${setId}_${index}_${remaining}`)],
        [
            ...(item?.audio ? [Markup.button.callback('🔊 استماع', `adhkar_aud_${setId}_${index}`)] : []),
            Markup.button.callback('⏭️ التالي', `adhkar_next_${setId}_${index}`),
        ],
        [Markup.button.callback('🔙 اختيار نوع الأذكار', 'adhkar_routine')],
        [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
    ];

    return { message, keyboard: Markup.inlineKeyboard(buttons) };
}

function renderCompleted(setId, Markup) {
    const set = ROUTINE_SETS[setId];
    const message =
        `✅ <b>أحسنت! أتممت ${set.label} بالكامل</b>\n\n` +
        `تقبّل الله منك وحفظك بحفظه وجعلها في ميزان حسناتك 🌿\n` +
        `💡 <i>دلَّ غيرك على الخير ليُكتب لك مثل أجره كلما قرأ أذكاره!</i>`;

    const keyboard = Markup.inlineKeyboard([
        [Markup.button.callback('📤 شارك الأجر مع أحبّائك (صدقة جارية)', 'share')],
        [Markup.button.callback('🔄 إعادة الأذكار', `adhkar_set_${setId}`)],
        [Markup.button.callback('🔙 اختيار نوع الأذكار', 'adhkar_routine')],
        [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
    ]);

    return { message, keyboard };
}

export default async function adhkarRoutine(client, Markup) {
    const menuKeyboard = Markup.inlineKeyboard([
        [Markup.button.callback('☀️ أذكار الصباح والمساء', 'adhkar_set_1')],
        [Markup.button.callback('🌙 أذكار النوم', 'adhkar_set_2')],
        [Markup.button.callback('🌅 أذكار الاستيقاظ من النوم', 'adhkar_set_3')],
        [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
    ]);

    client.action('adhkar_routine', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const text = '<b>📿 الأذكار التفاعلية بالعدّاد</b>\n\nاختر مجموعة الأذكار للبدء مع عدّاد التكرار التلقائي:';
        await ctx.reply(text, { parse_mode: 'HTML', reply_markup: menuKeyboard.reply_markup });
    });

    client.action(/^adhkar_set_(\d+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const setId = Number(ctx.match[1]);
        const set = ROUTINE_SETS[setId];
        if (!set || !set.data.length) return;

        const firstCount = Number(set.data[0]?.count) || 1;
        const { message, keyboard } = renderDhikrMessage(setId, 0, firstCount, Markup);
        await ctx.editMessageText(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup }).catch(async () => {
            await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
        });
    });

    client.action(/^adhkar_tap_(\d+)_(\d+)_(\d+)$/, async (ctx) => {
        const setId = Number(ctx.match[1]);
        let index = Number(ctx.match[2]);
        let remaining = Number(ctx.match[3]) - 1;
        const set = ROUTINE_SETS[setId];
        if (!set) return;

        await ctx.answerCbQuery(remaining > 0 ? `المتبقي ${remaining}` : '✅ تم الانتقال للذكر التالي').catch(() => {});

        if (remaining <= 0) {
            index += 1;
            if (index >= set.data.length) {
                const { message, keyboard } = renderCompleted(setId, Markup);
                await ctx.editMessageText(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup }).catch(() => {});
                return;
            }
            remaining = Number(set.data[index]?.count) || 1;
        }

        const { message, keyboard } = renderDhikrMessage(setId, index, remaining, Markup);
        await ctx.editMessageText(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup }).catch(() => {});
    });

    client.action(/^adhkar_next_(\d+)_(\d+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const setId = Number(ctx.match[1]);
        const nextIndex = Number(ctx.match[2]) + 1;
        const set = ROUTINE_SETS[setId];
        if (!set) return;

        if (nextIndex >= set.data.length) {
            const { message, keyboard } = renderCompleted(setId, Markup);
            await ctx.editMessageText(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup }).catch(() => {});
            return;
        }

        const count = Number(set.data[nextIndex]?.count) || 1;
        const { message, keyboard } = renderDhikrMessage(setId, nextIndex, count, Markup);
        await ctx.editMessageText(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup }).catch(() => {});
    });

    client.action(/^adhkar_aud_(\d+)_(\d+)$/, async (ctx) => {
        await ctx.answerCbQuery('🔊 جاري إرسال الصوت...').catch(() => {});
        const setId = Number(ctx.match[1]);
        const index = Number(ctx.match[2]);
        const item = ROUTINE_SETS[setId]?.data?.[index];
        if (!item?.audio) return;

        await ctx.replyWithAudio(item.audio, {
            caption: `<b>${ROUTINE_SETS[setId].label}</b> (${index + 1})`,
            parse_mode: 'HTML',
        }).catch(() => {});
    });
}
