import fs from 'fs-extra';
import path from 'path';
import { saveChatFromCtx } from '../module/database_telegram.js';
import { readChatRecord, updateChatRecord } from '../module/userPrefs.js';
import { getTodayStr, buildProgressBar, safeEditOrReply } from '../module/uiHelpers.js';

const quran = fs.readJsonSync(path.join(path.resolve(), './files/json/quran.json'));
const SURAH_BY_NUM = new Map(quran.map((s) => [Number(s.number), s]));

const FEATURED_SURAHS = [67, 36, 18, 56, 55, 78, 87, 88, 89, 93, 94, 112];
const SURAHS_PER_PAGE = 12;

function getMemState(record) {
    return {
        suraNo: 67,
        startAya: 1,
        chunkSize: 3,
        memorizedCount: 0,
        reviews: [], // [{ suraNo, startAya, endAya, nextReview }]
        ...(record?.memorize || {}),
    };
}

function maskAyahText(arText) {
    const words = (arText || '').trim().split(/\s+/);
    if (words.length <= 2) return `${words[0] || ''} …`;
    return `${words.slice(0, 2).join(' ')} ░░░░░`;
}

function renderMemorizeHome(record, Markup) {
    const st = getMemState(record);
    const today = getTodayStr();
    const dueReviews = (st.reviews || []).filter((r) => r.nextReview <= today);
    const curSurah = SURAH_BY_NUM.get(st.suraNo) || quran[0];
    const totalVerses = curSurah?.array_verses?.[0]?.length || 1;

    let message =
        `<b>🧠 مُحفّظ القرآن التفاعلي (الحفظ + الاختبار بالإخفاء)</b>\n\n` +
        `📖 السورة الحالية: <b>سورة ${curSurah.name}</b>\n` +
        `📍 المقطع الحالي: من الآية <b>${st.startAya}</b> (${st.chunkSize} آيات في كل جلسة)\n` +
        `<code>${buildProgressBar(Math.min(st.startAya - 1, totalVerses), totalVerses)}</code>\n` +
        `🏆 إجمالي المقاطع المحفوظة: <b>${st.memorizedCount || 0}</b>\n`;

    if (dueReviews.length) {
        const nextRev = dueReviews[0];
        const revSura = SURAH_BY_NUM.get(nextRev.suraNo);
        message += `\n🔁 <b>مراجعة مستحقة اليوم (${dueReviews.length}):</b> سورة ${revSura?.name || nextRev.suraNo} (${nextRev.startAya}–${nextRev.endAya})`;
    }

    const rows = [
        [
            Markup.button.callback('📖 ابدأ حفظ المقطع الحالي', `mem_study_${st.suraNo}_${st.startAya}`),
            Markup.button.callback('👁️ اختبر حفظي (إخفاء)', `mem_test_${st.suraNo}_${st.startAya}`),
        ],
    ];

    if (dueReviews.length) {
        const r = dueReviews[0];
        rows.push([Markup.button.callback(`🔁 راجع الآن: آيات ${r.startAya}–${r.endAya}`, `mem_test_${r.suraNo}_${r.startAya}`)]);
    }

    rows.push([
        Markup.button.callback(st.chunkSize === 3 ? '✔️ 3 آيات/جلسة' : '3 آيات/جلسة', 'mem_size_3'),
        Markup.button.callback(st.chunkSize === 5 ? '✔️ 5 آيات/جلسة' : '5 آيات/جلسة', 'mem_size_5'),
    ]);
    rows.push([
        Markup.button.callback('⭐ سور مقترحة للحفظ', 'mem_featured'),
        Markup.button.callback('📋 كل السور (114)', 'mem_surahs_1'),
    ]);
    rows.push([
        Markup.button.callback('🔙 تعلّم الإسلام', 'learning_hub'),
        Markup.button.callback('القائمة الرئيسية 🏠', 'start'),
    ]);

    return { message, keyboard: Markup.inlineKeyboard(rows) };
}

function renderChunkView(suraNo, startAya, mode, chunkSize, Markup) {
    const sura = SURAH_BY_NUM.get(Number(suraNo));
    const verses = sura?.array_verses?.[0] || [];
    if (!sura || !verses.length) return null;

    const safeStart = Math.max(1, Math.min(Number(startAya), verses.length));
    const slice = verses.slice(safeStart - 1, safeStart - 1 + chunkSize);
    const endAya = slice[slice.length - 1]?.id || safeStart;
    const isTest = mode === 'test';

    let message =
        `<b>${isTest ? '👁️ اختبار الحفظ (وضع الإخفاء)' : '📖 حفظ المقطع'} — سورة ${sura.name}</b>\n` +
        `📌 الآيات: <b>${safeStart} إلى ${endAya}</b> (من ${verses.length})\n\n`;

    for (const v of slice) {
        message += isTest ? `• ${maskAyahText(v.ar)} <b>(${v.id})</b>\n` : `${v.ar} <b>(${v.id})</b>\n`;
    }

    if (isTest) {
        message += `\n💡 اقرأ الآيات غيباً ثم اضغط <b>«كشف الآيات»</b> لمراجعة حفظك.`;
    } else {
        message += `\n💡 كرّر المقطع 5 مرات بتدبر ثم اختبر نفسك بوضع الإخفاء.`;
    }

    const rows = [
        [
            isTest
                ? Markup.button.callback('👁️ كشف الآيات للمراجعة', `mem_study_${sura.number}_${safeStart}`)
                : Markup.button.callback('🔒 اختبرني بالإخفاء', `mem_test_${sura.number}_${safeStart}`),
        ],
        [Markup.button.callback('✅ أتقنت المقطع (انتقل للتالي + جدولة مراجعة)', `mem_master_${sura.number}_${safeStart}_${endAya}`)],
    ];

    // أزرار الاستماع المباشر لكل آية في المقطع الحالي (للمساعدة على الحفظ الصحيح)
    const audioRow = slice.map((v) => Markup.button.callback(`🔊 آية ${v.id}`, `ayhaud_cur_${sura.number}_${v.id}`));
    for (let i = 0; i < audioRow.length; i += 3) {
        rows.push(audioRow.slice(i, i + 3));
    }

    const nav = [];
    if (safeStart > 1) nav.push(Markup.button.callback('➡️ المقطع السابق', `mem_study_${sura.number}_${Math.max(1, safeStart - chunkSize)}`));
    if (endAya < verses.length) nav.push(Markup.button.callback('المقطع التالي ⬅️', `mem_study_${sura.number}_${endAya + 1}`));
    if (nav.length) rows.push(nav);

    rows.push([
        Markup.button.callback('🧠 رئيسية المُحفّظ', 'memorize'),
        Markup.button.callback('القائمة الرئيسية 🏠', 'start'),
    ]);

    return { message: message.slice(0, 4090), keyboard: Markup.inlineKeyboard(rows) };
}

export default async function memorizeButton(client, Markup) {
    client.action('memorize', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const record = readChatRecord(ctx?.chat?.id) || {};
        const { message, keyboard } = renderMemorizeHome(record, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action(/^mem_size_(3|5)$/, async (ctx) => {
        const size = Number(ctx.match[1]);
        await saveChatFromCtx(ctx, client);
        const updated = updateChatRecord(ctx?.chat?.id, (data) => {
            data.memorize = { ...getMemState(data), chunkSize: size };
        });
        await ctx.answerCbQuery(`✅ تم ضبط الجلسة إلى ${size} آيات`).catch(() => {});
        const { message, keyboard } = renderMemorizeHome(updated || {}, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action('mem_featured', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const rows = [];
        for (let i = 0; i < FEATURED_SURAHS.length; i += 2) {
            const s1 = SURAH_BY_NUM.get(FEATURED_SURAHS[i]);
            const s2 = SURAH_BY_NUM.get(FEATURED_SURAHS[i + 1]);
            const pair = [];
            if (s1) pair.push(Markup.button.callback(`${s1.number}- ${s1.name}`, `mem_pick_${s1.number}`));
            if (s2) pair.push(Markup.button.callback(`${s2.number}- ${s2.name}`, `mem_pick_${s2.number}`));
            if (pair.length) rows.push(pair);
        }
        rows.push([Markup.button.callback('📋 عرض كل الـ 114 سورة', 'mem_surahs_1')]);
        rows.push([Markup.button.callback('🔙 رجوع للمُحفّظ', 'memorize')]);
        await safeEditOrReply(ctx, '<b>⭐ سور مقترحة للبدء في الحفظ:</b>', Markup.inlineKeyboard(rows));
    });

    client.action(/^mem_surahs_(\d+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const page = Number(ctx.match[1]);
        const totalPages = Math.ceil(quran.length / SURAHS_PER_PAGE);
        const safePage = Math.max(1, Math.min(page, totalPages));
        const slice = quran.slice((safePage - 1) * SURAHS_PER_PAGE, safePage * SURAHS_PER_PAGE);

        const rows = [];
        for (let i = 0; i < slice.length; i += 2) {
            const pair = [Markup.button.callback(`${slice[i].number}- ${slice[i].name}`, `mem_pick_${slice[i].number}`)];
            if (slice[i + 1]) {
                pair.push(Markup.button.callback(`${slice[i + 1].number}- ${slice[i + 1].name}`, `mem_pick_${slice[i + 1].number}`));
            }
            rows.push(pair);
        }
        const nav = [];
        if (safePage > 1) nav.push(Markup.button.callback('➡️ السابق', `mem_surahs_${safePage - 1}`));
        if (safePage < totalPages) nav.push(Markup.button.callback('التالي ⬅️', `mem_surahs_${safePage + 1}`));
        if (nav.length) rows.push(nav);
        rows.push([Markup.button.callback('🔙 رجوع للمُحفّظ', 'memorize')]);

        await safeEditOrReply(ctx, `<b>📋 اختر السورة للحفظ — صفحة ${safePage}/${totalPages}:</b>`, Markup.inlineKeyboard(rows));
    });

    client.action(/^mem_pick_(\d+)$/, async (ctx) => {
        const suraNo = Number(ctx.match[1]);
        const sura = SURAH_BY_NUM.get(suraNo);
        if (!sura) return;
        await saveChatFromCtx(ctx, client);
        const updated = updateChatRecord(ctx?.chat?.id, (data) => {
            const st = getMemState(data);
            st.suraNo = suraNo;
            st.startAya = 1;
            data.memorize = st;
        });
        await ctx.answerCbQuery(`📖 تم اختيار سورة ${sura.name}`).catch(() => {});
        const st = getMemState(updated || {});
        const view = renderChunkView(suraNo, 1, 'study', st.chunkSize, Markup);
        if (view) await safeEditOrReply(ctx, view.message, view.keyboard);
    });

    client.action(/^mem_(study|test)_(\d+)_(\d+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const record = readChatRecord(ctx?.chat?.id) || {};
        const st = getMemState(record);
        const view = renderChunkView(Number(ctx.match[2]), Number(ctx.match[3]), ctx.match[1], st.chunkSize, Markup);
        if (view) await safeEditOrReply(ctx, view.message, view.keyboard);
    });

    client.action(/^mem_master_(\d+)_(\d+)_(\d+)$/, async (ctx) => {
        const suraNo = Number(ctx.match[1]);
        const startAya = Number(ctx.match[2]);
        const endAya = Number(ctx.match[3]);
        const sura = SURAH_BY_NUM.get(suraNo);
        if (!sura) return;
        await saveChatFromCtx(ctx, client);

        const totalVerses = sura.array_verses?.[0]?.length || endAya;
        const finishedSurah = endAya >= totalVerses;
        const nextStart = finishedSurah ? 1 : endAya + 1;
        const reviewDate = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);

        const updated = updateChatRecord(ctx?.chat?.id, (data) => {
            const st = getMemState(data);
            st.suraNo = suraNo;
            st.startAya = nextStart;
            st.memorizedCount = (st.memorizedCount || 0) + 1;
            st.reviews = Array.isArray(st.reviews) ? st.reviews : [];
            // Remove matching old review if exists and schedule next review in 3 days
            st.reviews = st.reviews.filter((r) => !(r.suraNo === suraNo && r.startAya === startAya));
            st.reviews.push({ suraNo, startAya, endAya, nextReview: reviewDate });
            if (st.reviews.length > 30) st.reviews = st.reviews.slice(-30);
            data.memorize = st;
        });

        await ctx
            .answerCbQuery(
                finishedSurah
                    ? `🎉 مبارك! أتممت حفظ سورة ${sura.name} بالكامل!`
                    : '🎉 أحسنت! تم حفظ تقدمك وجدولة المراجعة بعد 3 أيام'
            )
            .catch(() => {});

        const st = getMemState(updated || {});
        if (finishedSurah) {
            const { message, keyboard } = renderMemorizeHome(updated || {}, Markup);
            await safeEditOrReply(ctx, message, keyboard);
        } else {
            const view = renderChunkView(suraNo, nextStart, 'study', st.chunkSize, Markup);
            if (view) await safeEditOrReply(ctx, view.message, view.keyboard);
        }
    });
}
