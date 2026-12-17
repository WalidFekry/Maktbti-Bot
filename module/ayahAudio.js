import fs from 'fs-extra';
import path from 'path';
import { readChatRecord, updateChatRecord } from './userPrefs.js';
import escapeHtml from './escapeHtml.js';

const __dirname = path.resolve();
const quran = fs.readJsonSync(path.join(__dirname, './files/json/quran.json'));
const SURAH_BY_NUM = new Map(quran.map((s) => [Number(s.number), s]));

export const AYAH_RECITERS = [
    { key: 'af', name: 'مشاري العفاسي', folder: 'Alafasy_128kbps' },
    { key: 'hs', name: 'محمود الحصري', folder: 'Husary_128kbps' },
    { key: 'mn', name: 'محمد المنشاوي', folder: 'Minshawy_Murattal_128kbps' },
    { key: 'ab', name: 'عبد الباسط عبد الصمد', folder: 'Abdul_Basit_Murattal_192kbps' },
];

const RECITER_MAP = new Map(AYAH_RECITERS.map((r) => [r.key, r]));

export function buildAyahAudioUrl(reciterKey, suraNo, ayaNo) {
    const reciter = RECITER_MAP.get(reciterKey) || AYAH_RECITERS[0];
    const s = String(Number(suraNo)).padStart(3, '0');
    const a = String(Number(ayaNo)).padStart(3, '0');
    return {
        reciter,
        url: `https://everyayah.com/data/${reciter.folder}/${s}${a}.mp3`,
    };
}

/**
 * Sends a single-verse audio recitation via Telegram with 1-tap reciter switching.
 * Remembers the user's preferred reciter in their database record.
 */
export async function sendAyahAudio(ctx, suraNo, ayaNo, requestedKey, Markup) {
    const sNum = Number(suraNo);
    const aNum = Number(ayaNo);
    const sura = SURAH_BY_NUM.get(sNum);
    const verses = sura?.array_verses?.[0] || [];
    const verse = verses.find((v) => Number(v.id) === aNum);
    if (!sura || !verse) return false;

    let reciterKey = requestedKey;
    if (!reciterKey || reciterKey === 'cur') {
        const saved = readChatRecord(ctx?.chat?.id)?.ayahReciter;
        reciterKey = RECITER_MAP.has(saved) ? saved : AYAH_RECITERS[0].key;
    } else if (RECITER_MAP.has(reciterKey)) {
        updateChatRecord(ctx?.chat?.id, (d) => {
            d.ayahReciter = reciterKey;
        });
    }

    const { reciter, url } = buildAyahAudioUrl(reciterKey, sNum, aNum);
    const ayahPreview = verse.ar.length > 350 ? `${verse.ar.slice(0, 350)}…` : verse.ar;

    const caption =
        `<b>🔊 سورة ${escapeHtml(sura.name)} – الآية ${aNum}</b>\n` +
        `🎙️ القارئ: <b>${escapeHtml(reciter.name)}</b>\n\n` +
        `﴿ ${escapeHtml(ayahPreview)} ﴾\n\n` +
        `<i>اختر قارئاً آخر للاستماع لنفس الآية:</i>`;

    const rows = [
        AYAH_RECITERS.slice(0, 2).map((r) =>
            Markup.button.callback(`${r.key === reciter.key ? '✅ ' : '🎙️ '}${r.name}`, `ayhaud_${r.key}_${sNum}_${aNum}`)
        ),
        AYAH_RECITERS.slice(2, 4).map((r) =>
            Markup.button.callback(`${r.key === reciter.key ? '✅ ' : '🎙️ '}${r.name}`, `ayhaud_${r.key}_${sNum}_${aNum}`)
        ),
        [
            Markup.button.callback('📖 عرض الآية والتفسير', `qread_v_${sNum}_${aNum}`),
            Markup.button.callback('القائمة الرئيسية 🏠', 'start'),
        ],
    ];

    await ctx.replyWithAudio(
        { url },
        {
            title: `سورة ${sura.name} - الآية ${aNum}`,
            performer: reciter.name,
            caption,
            parse_mode: 'HTML',
            reply_markup: Markup.inlineKeyboard(rows).reply_markup,
        }
    );
    return true;
}
