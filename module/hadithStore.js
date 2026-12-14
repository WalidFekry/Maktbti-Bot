import fs from 'fs-extra';
import path from 'path';
import normalizeArabic from './arabicNormalize.js';

export const hadiths = fs.readJsonSync(path.join(path.resolve(), './files/json/hadiths.json'));

const CATEGORY_DEFS = [
    { key: 'nawawi', name: 'الأربعون النووية', icon: '📜' },
    { key: 'qudsi', name: 'الأربعون القدسية', icon: '🌿' },
    { key: 'bukhari', name: 'صحيح البخاري', icon: '📗' },
    { key: 'muslim', name: 'صحيح مسلم', icon: '📘' },
    { key: 'riyad', name: 'رياض الصالحين', icon: '📙' },
];

export const HADITH_CATEGORIES = CATEGORY_DEFS.map((cat) => {
    const items = hadiths.filter((h) => h.categoryKey === cat.key);
    return {
        ...cat,
        items,
        count: items.length,
        label: `${cat.icon} ${cat.name} (${items.length})`,
    };
});

const CATEGORY_MAP = new Map(HADITH_CATEGORIES.map((c) => [c.key, c]));
const HADITH_BY_ID = new Map(hadiths.map((h) => [h.id, h]));

const hadithSearchIndex = hadiths.map((h) => ({
    hadith: h,
    titleNorm: normalizeArabic(`${h.title || ''} ${h.chapter || ''} ${h.category || ''}`),
    fullNorm: normalizeArabic(
        `${h.title || ''} ${h.chapter || ''} ${h.category || ''} ${h.narrator || ''} ${h.text || ''} ${h.source || ''} ${h.benefit || ''}`
    ),
}));

export function getHadithsCount() {
    return hadiths.length;
}

export function getHadithCategory(key) {
    return CATEGORY_MAP.get(key) || null;
}

export function getHadithById(id) {
    return HADITH_BY_ID.get(Number(id)) || null;
}

export function getRandomHadith(categoryKey = null) {
    const pool = categoryKey ? (CATEGORY_MAP.get(categoryKey)?.items || hadiths) : hadiths;
    return pool[Math.floor(Math.random() * pool.length)];
}

export function searchHadiths(queryText, limit = 8) {
    const q = normalizeArabic(queryText);
    if (q.length < 2) return [];
    const tokens = q.split(' ').filter(Boolean);
    const titleMatches = [];
    const bodyMatches = [];

    for (const entry of hadithSearchIndex) {
        if (tokens.every((t) => entry.titleNorm.includes(t))) {
            titleMatches.push(entry.hadith);
        } else if (tokens.every((t) => entry.fullNorm.includes(t))) {
            bodyMatches.push(entry.hadith);
        }
    }

    return [...titleMatches, ...bodyMatches].slice(0, limit);
}
