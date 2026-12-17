import axios from 'axios';
import fs from 'fs-extra';
import path from 'path';
import escapeHtml from './escapeHtml.js';

const __dirname = path.resolve();
const quran = fs.readJsonSync(path.join(__dirname, './files/json/quran.json'));
const SURAH_BY_NUM = new Map(quran.map((s) => [Number(s.number), s]));

export const TAFSIR_BOOKS = [
    { key: 'ik', label: 'ابن كثير', fullName: 'تفسير ابن كثير', quranComId: 14, jsdelivrSlug: 'ar-tafsir-ibn-kathir' },
    { key: 'sd', label: 'السعدي', fullName: 'تفسير السعدي', quranComId: 91, jsdelivrSlug: 'ar-tafseer-al-saddi' },
    { key: 'qt', label: 'القرطبي', fullName: 'تفسير القرطبي', quranComId: 90, jsdelivrSlug: 'ar-tafseer-al-qurtubi' },
    { key: 'tb', label: 'الطبري', fullName: 'تفسير الطبري', quranComId: 15, jsdelivrSlug: 'ar-tafsir-al-tabari' },
];

const BOOK_MAP = new Map(TAFSIR_BOOKS.map((b) => [b.key, b]));

// Bounded LRU cache (150 entries) to keep pagination & book switching instant without RAM bloat
const tafsirCache = new Map();
const MAX_CACHE_ENTRIES = 150;
const PAGE_MAX_CHARS = 3000;

function setCache(key, value) {
    if (tafsirCache.has(key)) tafsirCache.delete(key);
    else if (tafsirCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = tafsirCache.keys().next().value;
        tafsirCache.delete(oldestKey);
    }
    tafsirCache.set(key, value);
}

function cleanTafsirHtml(raw) {
    if (!raw || typeof raw !== 'string') return '';
    return raw
        .replace(/<\/(p|div|h[1-6]|li)>/gi, '\n\n')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&quot;/gi, '"')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function paginateText(text, maxChars = PAGE_MAX_CHARS) {
    if (!text) return [];
    if (text.length <= maxChars) return [text];

    const pages = [];
    let remaining = text;
    while (remaining.length > maxChars) {
        let cut = remaining.lastIndexOf('\n\n', maxChars);
        if (cut < maxChars * 0.45) cut = remaining.lastIndexOf('\n', maxChars);
        if (cut < maxChars * 0.45) cut = remaining.lastIndexOf('. ', maxChars);
        if (cut < maxChars * 0.45) cut = remaining.lastIndexOf(' ', maxChars);
        if (cut <= 0) cut = maxChars;

        pages.push(remaining.slice(0, cut).trim());
        remaining = remaining.slice(cut).trim();
    }
    if (remaining) pages.push(remaining);
    return pages;
}

/**
 * Fetches detailed Arabic tafsir for a given book and verse.
 * Primary: api.quran.com v4 | Automatic Fallback: jsDelivr spa5k/tafsir_api CDN.
 */
export async function fetchDetailedTafsir(bookKey, suraNo, ayaNo) {
    const book = BOOK_MAP.get(bookKey) || TAFSIR_BOOKS[0];
    const cacheKey = `${book.key}:${suraNo}:${ayaNo}`;
    if (tafsirCache.has(cacheKey)) {
        const hit = tafsirCache.get(cacheKey);
        setCache(cacheKey, hit);
        return hit;
    }

    let cleaned = '';

    // 1. Primary: Quran.com official v4 API
    try {
        const url = `https://api.quran.com/api/v4/tafsirs/${book.quranComId}/by_ayah/${suraNo}:${ayaNo}`;
        const res = await axios.get(url, { timeout: 8000 });
        cleaned = cleanTafsirHtml(res.data?.tafsir?.text || '');
    } catch {
        // fallback below
    }

    // 2. Automatic Fallback: jsDelivr CDN
    if (!cleaned) {
        try {
            const fbUrl = `https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir/${book.jsdelivrSlug}/${suraNo}/${ayaNo}.json`;
            const fbRes = await axios.get(fbUrl, { timeout: 8000 });
            cleaned = cleanTafsirHtml(fbRes.data?.text || '');
        } catch {
            // both sources failed
        }
    }

    if (!cleaned) return null;

    const pages = paginateText(cleaned, PAGE_MAX_CHARS);
    const result = { book, pages, totalPages: pages.length };
    setCache(cacheKey, result);
    return result;
}

/**
 * Renders a paginated Telegram HTML message + inline keyboard with instant book switching.
 */
export async function renderDetailedTafsirView(bookKey, suraNo, ayaNo, pageIdx, Markup) {
    const sura = SURAH_BY_NUM.get(Number(suraNo));
    const verses = sura?.array_verses?.[0] || [];
    const verse = verses.find((v) => Number(v.id) === Number(ayaNo));
    const book = BOOK_MAP.get(bookKey) || TAFSIR_BOOKS[0];

    const data = await fetchDetailedTafsir(book.key, suraNo, ayaNo);
    if (!data || !data.pages.length) return null;

    const safePage = Math.max(0, Math.min(Number(pageIdx) || 0, data.totalPages - 1));
    const suraLabel = sura ? `سورة ${sura.name}` : `سورة رقم ${suraNo}`;
    const ayahSnippet = verse?.ar
        ? `﴿ ${escapeHtml(verse.ar.length > 260 ? `${verse.ar.slice(0, 260)}…` : verse.ar)} ﴾\n\n`
        : '';

    const pageHeader = data.totalPages > 1 ? ` (صفحة ${safePage + 1}/${data.totalPages})` : '';
    const message =
        `<b>📚 ${book.fullName}${pageHeader}</b>\n` +
        `<b>📖 ${escapeHtml(suraLabel)} – الآية ${ayaNo}</b>\n\n` +
        ayahSnippet +
        `${escapeHtml(data.pages[safePage])}`;

    const rows = [];

    // Pagination row (when tafsir spans multiple pages)
    if (data.totalPages > 1) {
        const navRow = [];
        if (safePage > 0) {
            navRow.push(Markup.button.callback('➡️ الصفحة السابقة', `dtfs_${book.key}_${suraNo}_${ayaNo}_${safePage - 1}`));
        }
        if (safePage < data.totalPages - 1) {
            navRow.push(Markup.button.callback('الصفحة التالية ⬅️', `dtfs_${book.key}_${suraNo}_${ayaNo}_${safePage + 1}`));
        }
        if (navRow.length) rows.push(navRow);
    }

    // Quick-switch row across all 4 tafsirs (2x2 for clean readability on mobile)
    rows.push(
        TAFSIR_BOOKS.slice(0, 2).map((b) =>
            Markup.button.callback(`${b.key === book.key ? '✅ ' : '📘 '}${b.label}`, `dtfs_${b.key}_${suraNo}_${ayaNo}_0`)
        )
    );
    rows.push(
        TAFSIR_BOOKS.slice(2, 4).map((b) =>
            Markup.button.callback(`${b.key === book.key ? '✅ ' : '📘 '}${b.label}`, `dtfs_${b.key}_${suraNo}_${ayaNo}_0`)
        )
    );

    rows.push([
        Markup.button.callback('🌾 التفسير الميسّر والآية', `qread_v_${suraNo}_${ayaNo}`),
        Markup.button.callback('القائمة الرئيسية 🏠', 'start'),
    ]);

    return {
        message: message.slice(0, 4090),
        keyboard: Markup.inlineKeyboard(rows),
    };
}
