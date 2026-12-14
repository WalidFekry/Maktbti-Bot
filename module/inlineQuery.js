import fs from 'fs-extra';
import path from 'path';
import normalizeArabic from './arabicNormalize.js';
import escapeHtml from './escapeHtml.js';
import { getRandomHadith, searchHadiths } from './hadithStore.js';

const __dirname = path.resolve();
const tafseer = fs.readJsonSync(path.join(__dirname, './files/json/tafseerMouaser.json'));
const namesOfAllah = fs.readJsonSync(path.join(__dirname, './files/json/Names_Of_Allah.json'));
const hisnmuslim = fs.readJsonSync(path.join(__dirname, './files/json/hisnmuslim.json'));

const tafseerIndex = tafseer.map((item) => ({ item, text: normalizeArabic(`${item.sura_name_ar} ${item.aya_text_emlaey}`) }));
const namesIndex = namesOfAllah.map((item) => ({ item, text: normalizeArabic(`${item.name} ${item.text}`) }));
const hisnIndex = hisnmuslim.map((item) => ({ item, text: normalizeArabic(item.category) }));

export function buildInlineResults(rawQuery) {
    const q = normalizeArabic(rawQuery);
    const results = [];

    if (!q) {
        const randAyah = tafseer[Math.floor(Math.random() * tafseer.length)];
        results.push({
            type: 'article',
            id: `rand_ayah_${randAyah.sura_no}_${randAyah.aya_no}`,
            title: `📖 آية وتفسير: سورة ${randAyah.sura_name_ar.trim()} (${randAyah.aya_no})`,
            description: randAyah.aya_text_emlaey.slice(0, 80),
            input_message_content: {
                message_text:
                    `<b>📖 سورة ${randAyah.sura_name_ar.trim()} – الآية ${randAyah.aya_no}</b>\n\n` +
                    `﴿ ${randAyah.aya_text} ﴾\n\n` +
                    `<b>🌾 التفسير الميسر:</b>\n${randAyah.aya_tafseer.slice(0, 800)}\n\n@maktbti_bot`,
                parse_mode: 'HTML',
            },
        });

        const randHadith = getRandomHadith();
        results.push({
            type: 'article',
            id: `rand_hadith_${randHadith.id}`,
            title: `📜 حديث نبوي: ${randHadith.title.slice(0, 70)}`,
            description: randHadith.text.slice(0, 80),
            input_message_content: {
                message_text:
                    `<b>📜 ${escapeHtml(randHadith.category)} – ${escapeHtml(randHadith.title)}</b>\n\n` +
                    `${escapeHtml(randHadith.text)}\n\n` +
                    `📚 ${escapeHtml(randHadith.source)}\n@maktbti_bot`,
                parse_mode: 'HTML',
            },
        });

        const randName = namesOfAllah[Math.floor(Math.random() * namesOfAllah.length)];
        results.push({
            type: 'article',
            id: `rand_name_${randName.id || randName.name}`,
            title: `🌿 من أسماء الله الحسنى: ${randName.name}`,
            description: randName.text.slice(0, 80),
            input_message_content: {
                message_text: `<b>🌿 ${randName.name}</b>\n\n${randName.text}\n\n@maktbti_bot`,
                parse_mode: 'HTML',
            },
        });

        return results;
    }

    // 1) Quran verses
    let ayahCount = 0;
    for (const { item, text } of tafseerIndex) {
        if (text.includes(q)) {
            results.push({
                type: 'article',
                id: `ayah_${item.sura_no}_${item.aya_no}`,
                title: `📖 سورة ${item.sura_name_ar.trim()} (${item.aya_no})`,
                description: item.aya_text_emlaey.slice(0, 90),
                input_message_content: {
                    message_text:
                        `<b>📖 سورة ${item.sura_name_ar.trim()} – الآية ${item.aya_no}</b>\n\n` +
                        `﴿ ${item.aya_text} ﴾\n\n` +
                        `<b>🌾 التفسير الميسر:</b>\n${item.aya_tafseer.slice(0, 800)}\n\n@maktbti_bot`,
                    parse_mode: 'HTML',
                },
            });
            ayahCount += 1;
            if (ayahCount >= 6) break;
        }
    }

    // 2) Authentic Hadiths (1,000 curated)
    const matchedHadiths = searchHadiths(rawQuery, 4);
    for (const h of matchedHadiths) {
        results.push({
            type: 'article',
            id: `hadith_${h.id}`,
            title: `📜 ${h.title.slice(0, 72)}`,
            description: h.text.slice(0, 90),
            input_message_content: {
                message_text:
                    `<b>📜 ${escapeHtml(h.category)} – ${escapeHtml(h.title)}</b>\n\n` +
                    `${escapeHtml(h.text)}\n\n` +
                    `📚 ${escapeHtml(h.source)}\n@maktbti_bot`,
                parse_mode: 'HTML',
            },
        });
    }

    // 3) Names of Allah
    let nameCount = 0;
    for (const { item: n, text } of namesIndex) {
        if (text.includes(q)) {
            results.push({
                type: 'article',
                id: `name_${nameCount}_${n.name}`,
                title: `🌿 ${n.name}`,
                description: n.text.slice(0, 90),
                input_message_content: {
                    message_text: `<b>🌿 ${n.name}</b>\n\n${n.text}\n\n@maktbti_bot`,
                    parse_mode: 'HTML',
                },
            });
            nameCount += 1;
            if (nameCount >= 3) break;
        }
    }

    // 4) Hisn Al-Muslim Adhkar
    let dhikrCount = 0;
    for (const { item: cat, text } of hisnIndex) {
        if (text.includes(q) && cat.array?.[0]) {
            const first = cat.array[0];
            results.push({
                type: 'article',
                id: `dhikr_${cat.id}`,
                title: `📿 ${cat.category}`,
                description: first.text.slice(0, 90),
                input_message_content: {
                    message_text: `<b>📿 ${cat.category}</b>\n\n${first.text}\n\n@maktbti_bot`,
                    parse_mode: 'HTML',
                },
            });
            dhikrCount += 1;
            if (dhikrCount >= 3) break;
        }
    }

    return results.slice(0, 15);
}

export default async function inlineQueryHandler(client) {
    client.on('inline_query', async (ctx) => {
        try {
            const query = ctx.inlineQuery?.query || '';
            const results = buildInlineResults(query);
            await ctx.answerInlineQuery(results, { cache_time: 10 });
        } catch (error) {
            console.error('Inline query error:', error);
        }
    });
}
