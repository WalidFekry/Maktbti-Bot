import fs from 'fs-extra';
import path from 'path';
import { saveChatFromCtx } from '../module/database_telegram.js';
import normalizeArabic from '../module/arabicNormalize.js';
import { readChatRecord, updateChatRecord } from '../module/userPrefs.js';
import { safeEditOrReply } from '../module/uiHelpers.js';
import { renderDetailedTafsirView } from '../module/detailedTafsir.js';
import { sendAyahAudio } from '../module/ayahAudio.js';

const __dirname = path.resolve();
const quran = fs.readJsonSync(path.join(__dirname, './files/json/quran.json'));
const tafseer = fs.readJsonSync(path.join(__dirname, './files/json/tafseerMouaser.json'));

const tafseerMap = new Map();
const tafseerSearchIndex = tafseer.map((item) => {
    tafseerMap.set(`${item.sura_no}:${item.aya_no}`, item);
    return { item, normalized: normalizeArabic(item.aya_text_emlaey) };
});

const VERSES_PER_PAGE = 5;

export function findSurah(input) {
    const cleaned = normalizeArabic(input).replace(/^سوره\s+/, '').trim();
    const num = Number(cleaned);
    if (Number.isInteger(num) && num >= 1 && num <= 114) {
        return quran.find((s) => Number(s.number) === num);
    }
    return (
        quran.find((s) => normalizeArabic(s.name) === cleaned) ||
        quran.find((s) => normalizeArabic(s.name).includes(cleaned))
    );
}

export function renderVerseView(suraNo, ayaNo, Markup) {
    const sura = quran.find((s) => Number(s.number) === Number(suraNo));
    const verses = sura?.array_verses?.[0] || [];
    const verse = verses.find((v) => Number(v.id) === Number(ayaNo));
    if (!sura || !verse) return null;

    const tfs = tafseerMap.get(`${sura.number}:${verse.id}`);
    let message = `<b>📖 سورة ${sura.name} – الآية ${verse.id}</b>\n\n`;
    message += `﴿ ${verse.ar} ﴾\n\n`;
    if (tfs?.aya_tafseer) {
        message += `<b>🌾 التفسير الميسر:</b>\n${tfs.aya_tafseer}\n\n`;
    }
    message += `📌 الجزء: ${tfs?.jozz || '-'} | الصفحة: ${tfs?.page || '-'}`;

    const navRow = [];
    if (verse.id > 1) {
        navRow.push(Markup.button.callback('➡️ الآية السابقة', `qread_v_${sura.number}_${verse.id - 1}`));
    }
    if (verse.id < verses.length) {
        navRow.push(Markup.button.callback('الآية التالية ⬅️', `qread_v_${sura.number}_${verse.id + 1}`));
    }

    const rows = [];
    if (navRow.length) rows.push(navRow);
    rows.push([
        Markup.button.callback('🔊 استمع للآية', `ayhaud_cur_${sura.number}_${verse.id}`),
        Markup.button.callback('📚 تفسير ابن كثير (مُفصّل)', `dtfs_ik_${sura.number}_${verse.id}_0`),
    ]);
    rows.push([
        Markup.button.callback('📘 تفسير السعدي', `dtfs_sd_${sura.number}_${verse.id}_0`),
        Markup.button.callback('🎨 تصميم بطاقة للآية', `card_from_${sura.number}_${verse.id}`),
    ]);
    rows.push([
        Markup.button.callback('⭐ حفظ في المفضلة', `fav_ayah_${sura.number}_${verse.id}`),
        Markup.button.callback('🔖 حفظ موضع القراءة', `qread_bm_${sura.number}_${verse.id}`),
    ]);
    rows.push([
        Markup.button.callback('📖 أكمل من الفاصل', 'qread_resume'),
        Markup.button.callback('📌 مقاصد السورة', `surah_ov_${sura.number}`),
    ]);
    rows.push([Markup.button.callback('🔍 بحث جديد', 'quran_reader')]);
    rows.push([Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')]);

    return { message: message.slice(0, 4090), keyboard: Markup.inlineKeyboard(rows) };
}

export function renderSurahPage(suraNo, page, Markup) {
    const sura = quran.find((s) => Number(s.number) === Number(suraNo));
    const verses = sura?.array_verses?.[0] || [];
    if (!sura || !verses.length) return null;

    const totalPages = Math.ceil(verses.length / VERSES_PER_PAGE);
    const safePage = Math.max(1, Math.min(page, totalPages));
    const startIdx = (safePage - 1) * VERSES_PER_PAGE;
    const slice = verses.slice(startIdx, startIdx + VERSES_PER_PAGE);

    let message = `<b>📖 سورة ${sura.name}</b> (${sura.descent} – ${sura.number_verses} آية)\n`;
    message += `📄 صفحة ${safePage} من ${totalPages}\n\n`;
    for (const v of slice) {
        message += `${v.ar} <b>(${v.id})</b>\n`;
    }

    const navRow = [];
    if (safePage > 1) {
        navRow.push(Markup.button.callback('➡️ السابق', `qread_p_${sura.number}_${safePage - 1}`));
    }
    if (safePage < totalPages) {
        navRow.push(Markup.button.callback('التالي ⬅️', `qread_p_${sura.number}_${safePage + 1}`));
    }

    const firstAyaOnPage = slice[0]?.id || 1;
    const rows = [];
    if (navRow.length) rows.push(navRow);
    rows.push([
        Markup.button.callback('🔖 حفظ موضع القراءة هنا', `qread_bm_${sura.number}_${firstAyaOnPage}`),
        Markup.button.callback('📖 أكمل من الفاصل', 'qread_resume'),
    ]);
    rows.push([Markup.button.callback('🔍 بحث عن سورة أو آية أخرى', 'quran_reader')]);
    rows.push([Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')]);

    return { message: message.slice(0, 4090), keyboard: Markup.inlineKeyboard(rows) };
}

export function searchQuranVerses(queryText, limit = 8) {
    const q = normalizeArabic(queryText);
    if (q.length < 2) return [];
    const results = [];
    for (const entry of tafseerSearchIndex) {
        if (entry.normalized.includes(q)) {
            results.push(entry.item);
            if (results.length >= limit) break;
        }
    }
    return results;
}

export default async function quranReaderButton(client, Markup) {
    client.action('quran_reader', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        await ctx.scene.enter('quran_reader');
    });

    client.action(/^qread_v_(\d+)_(\d+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const view = renderVerseView(ctx.match[1], ctx.match[2], Markup);
        if (!view) return;
        await ctx.editMessageText(view.message, { parse_mode: 'HTML', reply_markup: view.keyboard.reply_markup }).catch(async () => {
            await ctx.reply(view.message, { parse_mode: 'HTML', reply_markup: view.keyboard.reply_markup });
        });
    });

    client.action(/^qread_p_(\d+)_(\d+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const view = renderSurahPage(ctx.match[1], Number(ctx.match[2]), Markup);
        if (!view) return;
        await safeEditOrReply(ctx, view.message, view.keyboard);
    });

    client.action(/^qread_bm_(\d+)_(\d+)$/, async (ctx) => {
        const suraNo = Number(ctx.match[1]);
        const ayaNo = Number(ctx.match[2]);
        const sura = quran.find((s) => Number(s.number) === suraNo);
        if (!sura) return;
        await saveChatFromCtx(ctx, client);
        updateChatRecord(ctx?.chat?.id, (data) => {
            data.quranBookmark = {
                sura: suraNo,
                aya: ayaNo,
                suraName: sura.name,
                savedAt: new Date().toISOString().slice(0, 10),
            };
        });
        await ctx.answerCbQuery(`🔖 تم حفظ الفاصل: سورة ${sura.name} – آية ${ayaNo}`).catch(() => {});
    });

    client.action('qread_resume', async (ctx) => {
        await saveChatFromCtx(ctx, client);
        const bm = readChatRecord(ctx?.chat?.id)?.quranBookmark;
        if (!bm?.sura || !bm?.aya) {
            return ctx.answerCbQuery('ℹ️ لم تحفظ موضع قراءة بعد؛ اضغط «🔖 حفظ موضع القراءة» عند أي آية.', { show_alert: true }).catch(() => {});
        }
        await ctx.answerCbQuery(`📖 متابعة سورة ${bm.suraName} – آية ${bm.aya}`).catch(() => {});
        const view = renderVerseView(bm.sura, bm.aya, Markup);
        if (view) await safeEditOrReply(ctx, view.message, view.keyboard);
    });

    client.action(/^dtfs_(ik|sd|qt|tb)_(\d+)_(\d+)_(\d+)$/, async (ctx) => {
        const [, bookKey, suraNo, ayaNo, pageIdx] = ctx.match;
        await ctx.answerCbQuery('⏳ جاري تحميل التفسير المفصّل...').catch(() => {});
        await saveChatFromCtx(ctx, client);

        const view = await renderDetailedTafsirView(bookKey, Number(suraNo), Number(ayaNo), Number(pageIdx), Markup);
        if (!view) {
            return ctx.reply('⚠️ تعذر جلب التفسير المفصّل حالياً، يرجى المحاولة مرة أخرى بعد قليل.');
        }
        await safeEditOrReply(ctx, view.message, view.keyboard);
    });

    client.action(/^ayhaud_(cur|af|hs|mn|ab)_(\d+)_(\d+)$/, async (ctx) => {
        const [, reciterKey, suraNo, ayaNo] = ctx.match;
        await ctx.answerCbQuery('🔊 جاري إرسال تلاوة الآية...').catch(() => {});
        await saveChatFromCtx(ctx, client);
        try {
            const ok = await sendAyahAudio(ctx, Number(suraNo), Number(ayaNo), reciterKey, Markup);
            if (!ok) await ctx.reply('⚠️ تعذر العثور على الآية المطلوبة.');
        } catch {
            await ctx.reply('⚠️ تعذر إرسال التلاوة الصوتية حالياً، يرجى المحاولة بعد قليل.');
        }
    });
}
