import { saveChatFromCtx } from '../module/database_telegram.js';
import { readChatRecord, updateChatRecord, getDisplayName } from '../module/userPrefs.js';
import { getTodayStr, computeNextStreak, buildProgressBar, safeEditOrReply } from '../module/uiHelpers.js';
import escapeHtml from '../module/escapeHtml.js';
import { kinshipList as kinshipItems } from './islamic_learning.js';
import { checkCardRateLimit, generateWrappedCard } from '../module/cardStudio.js';
import { getHijriParts } from '../module/smartCalendar.js';

const CHECKLIST_ITEMS = [
    { key: 'fajr', label: 'صلاة الفجر' },
    { key: 'rawatib', label: 'السنن الرواتب' },
    { key: 'adhkar_am', label: 'أذكار الصباح' },
    { key: 'duha', label: 'صلاة الضحى' },
    { key: 'quran', label: 'ورد القرآن' },
    { key: 'adhkar_pm', label: 'أذكار المساء' },
    { key: 'witr', label: 'الوتر وأذكار النوم' },
];

const RAWATIB_ITEMS = [
    { key: 'fajr_pre', label: '2 قبل الفجر', rakaat: 2 },
    { key: 'dhuhr_pre', label: '4 قبل الظهر', rakaat: 4 },
    { key: 'dhuhr_post', label: '2 بعد الظهر', rakaat: 2 },
    { key: 'maghrib_post', label: '2 بعد المغرب', rakaat: 2 },
    { key: 'isha_post', label: '2 بعد العشاء', rakaat: 2 },
];

function getDailyState(record) {
    const today = getTodayStr();
    const w = record?.worshipLog || {};
    const done = w.date === today && w.done ? { ...w.done } : {};
    const rawatib = w.rawatibDate === today && w.rawatib ? { ...w.rawatib } : {};
    return {
        today,
        done,
        rawatib,
        streak: w.streak || 0,
        fullDays: w.fullDays || 0,
        kinshipDone: w.kinshipDone || 0,
    };
}

function renderWorshipHub(Markup) {
    const message =
        `<b>🕌 عباداتي اليوم — رفيقك الإيماني اليومي</b>\n\n` +
        `اختر الأداة التي تريد متابعتها اليوم لرفع همتك وتنظيم عباداتك 🌿:`;

    const keyboard = Markup.inlineKeyboard([
        [
            Markup.button.callback('✅ دفتر العبادات اليومي', 'worship_checklist'),
            Markup.button.callback('🕌 السنن الرواتب الـ 12', 'sunnah_rawatib'),
        ],
        [
            Markup.button.callback('🌙 رفيق الصيام التطوعي', 'fasting'),
            Markup.button.callback('⏰ الضحى والوتر وقيام الليل', 'prayer_sunnah_times'),
        ],
        [
            Markup.button.callback('🤝 صلة الرحم والصدقة الخفية', 'kinship_deed'),
            Markup.button.callback('📊 حصاد الأسبوع الإيماني', 'weekly_digest'),
        ],
        [Markup.button.callback('🎨 بطاقة حصادك الشهري (صورة للمشاركة)', 'monthly_wrapped')],
        [
            Markup.button.callback('📤 شارك البوت (صدقة جارية)', 'share'),
            Markup.button.callback('القائمة الرئيسية 🏠', 'start'),
        ],
    ]);

    return { message, keyboard };
}

function renderChecklistView(record, Markup) {
    const st = getDailyState(record);
    const completedCount = CHECKLIST_ITEMS.filter((i) => st.done[i.key]).length;
    const total = CHECKLIST_ITEMS.length;

    const message =
        `<b>✅ دفتر العبادات اليومي التفاعلي</b>\n\n` +
        `📊 إنجاز اليوم: <b>${completedCount}/${total}</b>\n` +
        `<code>${buildProgressBar(completedCount, total)}</code>\n` +
        `🔥 أيام الإنجاز المتتالية: <b>${st.streak}</b> | 🏆 أيام مكتملة: <b>${st.fullDays}</b>\n\n` +
        `اضغط على كل عبادة عند إتمامها لتسجيلها فوراً 🌿:`;

    const rows = [];
    for (let i = 0; i < CHECKLIST_ITEMS.length; i += 2) {
        const a = CHECKLIST_ITEMS[i];
        const pair = [
            Markup.button.callback(`${st.done[a.key] ? '✅' : '⬜'} ${a.label}`, `wcheck_toggle_${a.key}`),
        ];
        if (CHECKLIST_ITEMS[i + 1]) {
            const b = CHECKLIST_ITEMS[i + 1];
            pair.push(
                Markup.button.callback(`${st.done[b.key] ? '✅' : '⬜'} ${b.label}`, `wcheck_toggle_${b.key}`)
            );
        }
        rows.push(pair);
    }

    if (completedCount === total) {
        rows.push([Markup.button.callback('🎉 أتممت عبادات اليوم! شارك الأجر مع أحبّائك 📤', 'share')]);
    }
    rows.push([
        Markup.button.callback('🕌 السنن الرواتب الـ 12', 'sunnah_rawatib'),
        Markup.button.callback('📊 حصاد الأسبوع', 'weekly_digest'),
    ]);
    rows.push([
        Markup.button.callback('🔙 عباداتي اليوم', 'worship_hub'),
        Markup.button.callback('القائمة الرئيسية 🏠', 'start'),
    ]);

    return { message, keyboard: Markup.inlineKeyboard(rows) };
}

function renderRawatibView(record, Markup) {
    const st = getDailyState(record);
    const doneRakaat = RAWATIB_ITEMS.reduce((acc, item) => acc + (st.rawatib[item.key] ? item.rakaat : 0), 0);

    const message =
        `<b>🕌 السنن الرواتب الـ 12 (بيتٌ في الجنة)</b>\n\n` +
        `قال النبي ﷺ: «مَنْ صَلَّى اثْنَتَيْ عَشْرَةَ رَكْعَةً فِي يَوْمٍ وَلَيْلَةٍ بُنِيَ لَهُ بِهِنَّ بَيْتٌ فِي الْجَنَّةِ» (رواه مسلم).\n\n` +
        `📊 إنجازك اليوم: <b>${doneRakaat}/12 ركعة</b>\n` +
        `<code>${buildProgressBar(doneRakaat, 12)}</code>\n\n` +
        `اضغط على كل سنة بعد أدائها:`;

    const rows = RAWATIB_ITEMS.map((item) => [
        Markup.button.callback(`${st.rawatib[item.key] ? '✅' : '⬜'} ${item.label}`, `rawatib_toggle_${item.key}`),
    ]);
    rows.push([
        Markup.button.callback('✅ دفتر العبادات اليومي', 'worship_checklist'),
        Markup.button.callback('🔙 عباداتي اليوم', 'worship_hub'),
    ]);
    rows.push([Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')]);

    return { message, keyboard: Markup.inlineKeyboard(rows) };
}

function renderKinshipView(index, record, Markup) {
    const safeIdx = ((index % kinshipItems.length) + kinshipItems.length) % kinshipItems.length;
    const item = kinshipItems[safeIdx];
    const doneCount = record?.worshipLog?.kinshipDone || 0;

    const message =
        `<b>🤝 صلة الرحم والصدقة الخفية (${safeIdx + 1}/${kinshipItems.length})</b>\n` +
        `<b>🏷️ ${escapeHtml(item.title)}</b>\n\n` +
        `${escapeHtml(item.text)}\n\n` +
        `📚 <b>الدليل:</b> ${escapeHtml(item.source)}\n` +
        `🌿 أعمال خير طبّقتها: <b>${doneCount}</b>`;

    const keyboard = Markup.inlineKeyboard([
        [Markup.button.callback('✅ طبّقت هذا العمل اليوم', `kinship_done_${safeIdx}`)],
        [
            Markup.button.callback('➡️ السابق', `kinship_idx_${safeIdx - 1}`),
            Markup.button.callback('🎲 فكرة أخرى', `kinship_idx_${Math.floor(Math.random() * kinshipItems.length)}`),
            Markup.button.callback('التالي ⬅️', `kinship_idx_${safeIdx + 1}`),
        ],
        [
            Markup.button.callback('🔙 عباداتي اليوم', 'worship_hub'),
            Markup.button.callback('القائمة الرئيسية 🏠', 'start'),
        ],
    ]);

    return { message, keyboard };
}

export default async function worshipChecklistButton(client, Markup) {
    client.action('worship_hub', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const { message, keyboard } = renderWorshipHub(Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action('worship_checklist', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const record = readChatRecord(ctx?.chat?.id) || {};
        const { message, keyboard } = renderChecklistView(record, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action(/^wcheck_toggle_([a-z_]+)$/, async (ctx) => {
        const key = ctx.match[1];
        if (!CHECKLIST_ITEMS.some((i) => i.key === key)) return;
        await saveChatFromCtx(ctx, client);

        const today = getTodayStr();
        let allCompletedNow = false;
        const updated = updateChatRecord(ctx?.chat?.id, (data) => {
            const w = data.worshipLog || {};
            if (w.date !== today) {
                w.date = today;
                w.done = {};
                w.completedLoggedToday = false;
            }
            w.done = w.done || {};
            w.done[key] = !w.done[key];

            const count = CHECKLIST_ITEMS.filter((i) => w.done[i.key]).length;
            if (count > 0 && w.lastActiveDate !== today) {
                w.streak = computeNextStreak(w.lastActiveDate, w.streak || 0, today);
                w.lastActiveDate = today;
            }
            if (count === CHECKLIST_ITEMS.length && !w.completedLoggedToday) {
                w.fullDays = (w.fullDays || 0) + 1;
                w.completedLoggedToday = true;
                allCompletedNow = true;
            }
            data.worshipLog = w;
        });

        await ctx
            .answerCbQuery(allCompletedNow ? '🎉 ما شاء الله! أتممت دفتر عبادات اليوم بالكامل!' : '✅ تم التحديث')
            .catch(() => {});
        const { message, keyboard } = renderChecklistView(updated || {}, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action('sunnah_rawatib', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const record = readChatRecord(ctx?.chat?.id) || {};
        const { message, keyboard } = renderRawatibView(record, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action(/^rawatib_toggle_([a-z_]+)$/, async (ctx) => {
        const key = ctx.match[1];
        if (!RAWATIB_ITEMS.some((i) => i.key === key)) return;
        await saveChatFromCtx(ctx, client);

        const today = getTodayStr();
        let completed12 = false;
        const updated = updateChatRecord(ctx?.chat?.id, (data) => {
            const w = data.worshipLog || {};
            if (w.rawatibDate !== today) {
                w.rawatibDate = today;
                w.rawatib = {};
            }
            w.rawatib = w.rawatib || {};
            w.rawatib[key] = !w.rawatib[key];

            const doneRakaat = RAWATIB_ITEMS.reduce((acc, item) => acc + (w.rawatib[item.key] ? item.rakaat : 0), 0);
            if (doneRakaat === 12) {
                completed12 = true;
                if (w.date !== today) {
                    w.date = today;
                    w.done = {};
                }
                w.done = w.done || {};
                w.done.rawatib = true;
            }
            data.worshipLog = w;
        });

        await ctx
            .answerCbQuery(completed12 ? '🏡 ما شاء الله! أتممت الـ 12 ركعة اليوم، تقبّل الله منك!' : '✅ تم التحديث')
            .catch(() => {});
        const { message, keyboard } = renderRawatibView(updated || {}, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action('kinship_deed', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const record = readChatRecord(ctx?.chat?.id) || {};
        const idx = Math.floor(Math.random() * kinshipItems.length);
        const { message, keyboard } = renderKinshipView(idx, record, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action(/^kinship_idx_(-?\d+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const record = readChatRecord(ctx?.chat?.id) || {};
        const { message, keyboard } = renderKinshipView(Number(ctx.match[1]), record, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action(/^kinship_done_(\d+)$/, async (ctx) => {
        await saveChatFromCtx(ctx, client);
        const updated = updateChatRecord(ctx?.chat?.id, (data) => {
            data.worshipLog = data.worshipLog || {};
            data.worshipLog.kinshipDone = (data.worshipLog.kinshipDone || 0) + 1;
        });
        await ctx.answerCbQuery('🌿 بارك الله فيك وتقبّل الله منك!').catch(() => {});
        const { message, keyboard } = renderKinshipView(Number(ctx.match[1]), updated || {}, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action('monthly_wrapped', async (ctx) => {
        if (!checkCardRateLimit(ctx?.from?.id || ctx?.chat?.id)) {
            return ctx
                .answerCbQuery('⏳ وصلت للحد الأقصى لتصميم البطاقات (5 في الساعة)، حاول لاحقاً.', { show_alert: true })
                .catch(() => {});
        }
        await ctx.answerCbQuery('🎨 جاري تصميم بطاقة حصادك الشهري...').catch(() => {});
        await saveChatFromCtx(ctx, client);

        const record = readChatRecord(ctx?.chat?.id) || {};
        const hijri = getHijriParts(record?.hijriOffset ?? null);
        const monthYearAr = hijri.m.clone().locale('ar-SA').format('iMMMM iYYYY');
        const periodLabel = `حصاد شهر ${monthYearAr} هـ`;
        const userName = getDisplayName(ctx);

        const res = await generateWrappedCard({
            userName,
            periodLabel,
            stats: {
                tasbeehTotal: record?.tasbeeh?.total || 0,
                fastingCount: record?.fasting?.count || 0,
                memorizedCount: record?.memorize?.memorizedCount || 0,
                khatmaStep: record?.khatma?.currentStep || 0,
                fullWorshipDays: record?.worshipLog?.fullDays || 0,
                quizScore: record?.quizStats?.score || 0,
            },
        });

        if (!res?.success || !res?.buffer) {
            return ctx.reply('⚠️ تعذر إنشاء بطاقة الحصاد حالياً، يرجى المحاولة بعد قليل.');
        }

        const keyboard = Markup.inlineKeyboard([
            [
                Markup.button.callback('🏅 أوسمتي وإنجازاتي', 'my_achievements'),
                Markup.button.callback('📤 شارك البوت', 'share'),
            ],
            [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
        ]);

        await ctx.replyWithPhoto(
            { source: res.buffer, filename: 'maktbti_wrapped.jpg' },
            {
                caption:
                    `📊 <b>${escapeHtml(periodLabel)} — ${escapeHtml(userName)}</b>\n\n` +
                    `🌿 شارك بطاقة إنجازك مع أهلك وأصدقائك لتحفيزهم على الطاعة!\n` +
                    `#بوت_مكتبتي | @${ctx?.botInfo?.username || 'maktbti_bot'}`,
                parse_mode: 'HTML',
                reply_markup: keyboard.reply_markup,
            }
        );
    });
}
