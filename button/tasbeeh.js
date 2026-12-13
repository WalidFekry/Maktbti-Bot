import fs from 'fs-extra';
import path from 'path';
import { saveChatFromCtx } from '../module/database_telegram.js';

const __dirname = path.resolve();

const PHRASES = [
    'سبحان الله',
    'الحمد لله',
    'الله أكبر',
    'أستغفر الله العظيم وأتوب إليه',
    'لا حول ولا قوة إلا بالله',
    'اللهم صلِّ وسلِّم على نبينا محمد ﷺ',
];

function getTodayStr() {
    return new Date().toISOString().slice(0, 10);
}

function getUserDbPath(userId) {
    if (userId === undefined || userId === null || !/^-?\d+$/.test(String(userId))) return null;
    return path.join(__dirname, `./database/${userId}.json`);
}

function loadTasbeeh(userId) {
    const dbPath = getUserDbPath(userId);
    const today = getTodayStr();
    const fallback = { phraseIdx: 0, count: 0, todayDate: today, todayCount: 0, total: 0 };
    if (!dbPath || !fs.existsSync(dbPath)) return fallback;
    const data = fs.readJsonSync(dbPath);
    const t = { ...fallback, ...(data.tasbeeh || {}) };
    if (t.todayDate !== today) {
        t.todayDate = today;
        t.todayCount = 0;
    }
    return t;
}

function saveTasbeeh(userId, state) {
    const dbPath = getUserDbPath(userId);
    if (!dbPath || !fs.existsSync(dbPath)) return;
    const data = fs.readJsonSync(dbPath);
    data.tasbeeh = state;
    fs.writeJsonSync(dbPath, data, { spaces: '\t' });
}

function renderTasbeeh(state, Markup) {
    const phrase = PHRASES[state.phraseIdx] || PHRASES[0];
    const message =
        `<b>📿 المسبحة الإلكترونية</b>\n\n` +
        `✨ <b>${phrase}</b>\n\n` +
        `🔢 العدّاد الحالي: <b>${state.count}</b>\n` +
        `📅 تسبيحاتك اليوم: <b>${state.todayCount}</b>\n` +
        `🏆 الإجمالي الكلي: <b>${state.total}</b>`;

    const keyboard = Markup.inlineKeyboard([
        [Markup.button.callback(`📿 سبّح (${state.count})`, 'tasbeeh_inc')],
        [
            Markup.button.callback('🔄 تغيير الذكر', 'tasbeeh_next'),
            Markup.button.callback('♻️ تصفير العداد', 'tasbeeh_reset'),
        ],
        [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
    ]);

    return { message, keyboard };
}

export default async function tasbeehButton(client, Markup) {
    client.action('tasbeeh', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const state = loadTasbeeh(ctx?.chat?.id);
        const { message, keyboard } = renderTasbeeh(state, Markup);
        await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
    });

    client.action('tasbeeh_inc', async (ctx) => {
        const chatId = ctx?.chat?.id;
        const state = loadTasbeeh(chatId);
        state.count += 1;
        state.todayCount += 1;
        state.total += 1;
        saveTasbeeh(chatId, state);

        const milestone = state.count % 33 === 0 ? `🎉 ما شاء الله! أتممت ${state.count}` : `+1 (${state.count})`;
        await ctx.answerCbQuery(milestone).catch(() => {});

        const { message, keyboard } = renderTasbeeh(state, Markup);
        await ctx.editMessageText(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup }).catch(() => {});
    });

    client.action('tasbeeh_next', async (ctx) => {
        await ctx.answerCbQuery('🔄 تم تغيير الذكر').catch(() => {});
        const chatId = ctx?.chat?.id;
        const state = loadTasbeeh(chatId);
        state.phraseIdx = (state.phraseIdx + 1) % PHRASES.length;
        state.count = 0;
        saveTasbeeh(chatId, state);

        const { message, keyboard } = renderTasbeeh(state, Markup);
        await ctx.editMessageText(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup }).catch(() => {});
    });

    client.action('tasbeeh_reset', async (ctx) => {
        await ctx.answerCbQuery('♻️ تم تصفير العدّاد الحالي').catch(() => {});
        const chatId = ctx?.chat?.id;
        const state = loadTasbeeh(chatId);
        state.count = 0;
        saveTasbeeh(chatId, state);

        const { message, keyboard } = renderTasbeeh(state, Markup);
        await ctx.editMessageText(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup }).catch(() => {});
    });
}
