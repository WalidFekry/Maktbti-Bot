/**
 * Normalizes Arabic text for accent-insensitive search (removes tashkeel/diacritics and unifies letter variants).
 * @param {string} text
 * @returns {string}
 */
export default function normalizeArabic(text) {
    if (!text) return '';
    return String(text)
        .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
        .replace(/[أإآٱ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .replace(/ـ/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}
