import { saveChatFromCtx } from '../module/database_telegram.js';
import { readChatRecord, updateChatRecord } from '../module/userPrefs.js';
import { getTodayStr, buildProgressBar, safeEditOrReply } from '../module/uiHelpers.js';

const PHRASES = [
    { key: 'subhan', text: 'سبحان الله' },
    { key: 'hamd', text: 'الحمد لله' },
    { key: 'akbar', text: 'الله أكبر' },
    { key: 'istighfar', text: 'أستغفر الله العظيم وأتوب إليه' },
    { key: 'hawqala', text: 'لا حول ولا قوة إلا بالله' },
    { key: 'salawat', text: 'اللهم صلِّ وسلِّم على نبينا محمد ﷺ' },
];

function loadTasbeeh(chatId) {
    const today = getTodayStr();
    const fallback = {
        phraseIdx: 0,
        count: 0,
        todayDate: today,
        todayCount: 0,
        total: 0,
        dailyGoal: 100,
        todayByKey: {},
    };
    const data = readChatRecord(chatId);
    if (!data) return fallback;
    const t = { ...fallback, ...(data.tasbeeh || {}) };
    if (t.todayDate !== today) {
        t.todayDate = today;
        t.todayCount = 0;
        t.todayByKey = {};
    }
    t.todayByKey = t.todayByKey || {};
    return t;
}

function saveTasbeeh(chatId, state) {
    updateChatRecord(chatId, (data) => {
        data.tasbeeh = state;
    });
}

function renderTasbeeh(state, Markup) {
    const phrase = PHRASES[state.phraseIdx] || PHRASES[0];
    const goal = state.dailyGoal || 100;
    const istighfarToday = state.todayByKey?.istighfar || 0;
    const salawatToday = state.todayByKey?.salawat || 0;

    const message =
        `<b>📿 المسبحة الإلكترونية وأهداف الذكر اليومية</b>\n\n` +
        `🌿 <b>${phrase.text}</b>\n\n` +
        `🔢 العدّاد الحالي: <b>${state.count}</b>\n` +
        `📅 إجمالي اليوم: <b>${state.todayCount}</b> | 🏆 الكلي: <b>${state.total}</b>\n\n` +
        `🎯 <b>أهدافك اليومية (${goal}):</b>\n` +
        `• الاستغفار: <b>${istighfarToday}/${goal}</b> <code>${buildProgressBar(istighfarToday, goal, 8)}</code>\n` +
        `• الصلاة على النبي ﷺ: <b>${salawatToday}/${goal}</b> <code>${buildProgressBar(salawatToday, goal, 8)}</code>`;

    const keyboard = Markup.inlineKeyboard([
        [
            Markup.button.callback(`📿 سبّح +1 (${state.count})`, 'tasbeeh_inc_1'),
            Markup.button.callback('⚡ +10', 'tasbeeh_inc_10'),
        ],
        [
            Markup.button.callback('🤲 استغفار', 'tasbeeh_pick_3'),
            Markup.button.callback('💚 صلاة على النبي ﷺ', 'tasbeeh_pick_5'),
        ],
        [
            Markup.button.callback('🔄 ذكر آخر', 'tasbeeh_next'),
            Markup.button.callback(`🎯 الهدف (${goal})`, 'tasbeeh_goal_cycle'),
            Markup.button.callback('♻️ تصفير', 'tasbeeh_reset'),
        ],
        [
            Markup.button.callback('📤 شارك الأجر', 'share'),
            Markup.button.callback('القائمة الرئيسية 🏠', 'start'),
        ],
    ]);

    return { message, keyboard };
}

export default async function tasbeehButton(client, Markup) {
    client.action('tasbeeh', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const state = loadTasbeeh(ctx?.chat?.id);
        const { message, keyboard } = renderTasbeeh(state, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    async function handleIncrement(ctx, step) {
        const chatId = ctx?.chat?.id;
        await saveChatFromCtx(ctx, client);
        const state = loadTasbeeh(chatId);
        const phrase = PHRASES[state.phraseIdx] || PHRASES[0];

        state.count += step;
        state.todayCount += step;
        state.total += step;
        state.todayByKey[phrase.key] = (state.todayByKey[phrase.key] || 0) + step;
        saveTasbeeh(chatId, state);

        const goal = state.dailyGoal || 100;
        const keyTotal = state.todayByKey[phrase.key];
        const hitGoal = keyTotal >= goal && keyTotal - step < goal;
        const notice = hitGoal
            ? `🎉 ما شاء الله! أتممت هدف اليوم (${goal}) لهذا الذكر!`
            : state.count % 33 === 0
            ? `🎉 ما شاء الله! أتممت ${state.count}`
            : `+${step} (${state.count})`;

        await ctx.answerCbQuery(notice).catch(() => {});
        const { message, keyboard } = renderTasbeeh(state, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    }

    client.action('tasbeeh_inc', (ctx) => handleIncrement(ctx, 1));
    client.action(/^tasbeeh_inc_(1|10)$/, (ctx) => handleIncrement(ctx, Number(ctx.match[1])));

    client.action(/^tasbeeh_pick_(\d+)$/, async (ctx) => {
        const idx = Number(ctx.match[1]);
        if (idx < 0 || idx >= PHRASES.length) return;
        const chatId = ctx?.chat?.id;
        const state = loadTasbeeh(chatId);
        state.phraseIdx = idx;
        state.count = 0;
        saveTasbeeh(chatId, state);

        await ctx.answerCbQuery(`🌿 ${PHRASES[idx].text}`).catch(() => {});
        const { message, keyboard } = renderTasbeeh(state, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action('tasbeeh_goal_cycle', async (ctx) => {
        const chatId = ctx?.chat?.id;
        const state = loadTasbeeh(chatId);
        const goals = [33, 100, 300];
        const nextGoal = goals[(goals.indexOf(state.dailyGoal || 100) + 1) % goals.length];
        state.dailyGoal = nextGoal;
        saveTasbeeh(chatId, state);

        await ctx.answerCbQuery(`🎯 تم ضبط الهدف اليومي إلى ${nextGoal}`).catch(() => {});
        const { message, keyboard } = renderTasbeeh(state, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action('tasbeeh_next', async (ctx) => {
        await ctx.answerCbQuery('🔄 تم تغيير الذكر').catch(() => {});
        const chatId = ctx?.chat?.id;
        const state = loadTasbeeh(chatId);
        state.phraseIdx = (state.phraseIdx + 1) % PHRASES.length;
        state.count = 0;
        saveTasbeeh(chatId, state);

        const { message, keyboard } = renderTasbeeh(state, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action('tasbeeh_reset', async (ctx) => {
        await ctx.answerCbQuery('♻️ تم تصفير العدّاد الحالي').catch(() => {});
        const chatId = ctx?.chat?.id;
        const state = loadTasbeeh(chatId);
        state.count = 0;
        saveTasbeeh(chatId, state);

        const { message, keyboard } = renderTasbeeh(state, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });
}
