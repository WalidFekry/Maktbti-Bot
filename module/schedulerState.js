import fs from 'fs-extra';
import path from 'path';

const __dirname = path.resolve();
const STATE_PATH = path.join(__dirname, './database/_scheduler_state.json');

export const DEFAULT_SCHEDULES = [
    { key: 'time_Hijri', label: 'التقويم الهجري 📅', defaultTime: '12:05 AM', frequency: 'يومياً' },
    { key: 'time_quran', label: 'تلاوة القرآن اليومية 🎧', defaultTime: '3:00 AM', frequency: 'يومياً' },
    { key: 'time_adhkar_morning', label: 'أذكار الصباح ☀️', defaultTime: '6:30 AM', frequency: 'يومياً' },
    { key: 'time_video', label: 'فيديو قرآني 🎥', defaultTime: '8:00 AM', frequency: 'يومياً' },
    { key: 'time_friday', label: 'سنن يوم الجمعة وسورة الكهف 🕌', defaultTime: '9:00 AM', frequency: 'الجمعة' },
    { key: 'time_zakat_check', label: 'فحص تذكير حَول الزكاة 💰', defaultTime: '9:30 AM', frequency: 'يومياً' },
    { key: 'time_seasonal', label: 'حملات المواسم والمناسبات 🌙', defaultTime: '10:00 AM', frequency: 'المواسم' },
    { key: 'time_hadith', label: 'حديث نبوي يومي 📜', defaultTime: '10:30 AM', frequency: 'يومياً' },
    { key: 'time_daily_series', label: 'السلسلة العلمية اليومية 🌱', defaultTime: '11:30 AM', frequency: 'يومياً' },
    { key: 'time_photo', label: 'صورة إسلامية 🖼️', defaultTime: '12:05 PM', frequency: 'يومياً' },
    { key: 'time_daily_quiz', label: 'سؤال ديني تفاعلي يومي ⁉️', defaultTime: '2:00 PM', frequency: 'يومياً' },
    { key: 'time_tafseer', label: 'آية وتفسير ميسر 🌾', defaultTime: '3:00 PM', frequency: 'يومياً' },
    { key: 'time_friday_maghrib', label: 'ساعة الاستجابة يوم الجمعة 🌇', defaultTime: '4:30 PM', frequency: 'الجمعة' },
    { key: 'time_adhkar_evening', label: 'أذكار المساء 🌙', defaultTime: '5:00 PM', frequency: 'يومياً' },
    { key: 'time_story', label: 'قصة وعبرة يومية 📚', defaultTime: '6:30 PM', frequency: 'يومياً' },
    { key: 'time_khatma', label: 'تذكير ورد ختمة القرآن 🎯', defaultTime: '7:00 PM', frequency: 'يومياً' },
    { key: 'time_thursday_night', label: 'ليلة الجمعة والصلاة على النبي ﷺ', defaultTime: '7:30 PM', frequency: 'الخميس' },
    { key: 'time_quote', label: 'الاقتباس اليومي 💬', defaultTime: '8:00 PM', frequency: 'يومياً' },
    { key: 'time_fasting_eve', label: 'تذكير ليلة الصيام التطوعي 🌙', defaultTime: '8:30 PM', frequency: 'ليالي الصيام' },
    { key: 'time_weekly_digest', label: 'حصاد الأسبوع الإيماني 📊', defaultTime: '8:45 PM', frequency: 'الجمعة' },
];

const VALID_TIME_RE = /^(1[0-2]|[1-9]):[0-5][0-9]\s(AM|PM)$/;

function loadState() {
    try {
        if (fs.existsSync(STATE_PATH)) {
            return fs.readJsonSync(STATE_PATH);
        }
    } catch {
        // ignore corrupt state
    }
    return { cursors: {}, sentSeasons: {}, hijriOffset: 0, overrides: {} };
}

function saveState(state) {
    try {
        fs.ensureDirSync(path.dirname(STATE_PATH));
        fs.writeJsonSync(STATE_PATH, state, { spaces: '\t' });
    } catch (err) {
        console.warn('Failed to persist scheduler state:', err.message);
    }
}

export function getGlobalHijriOffset() {
    const state = loadState();
    const val = Number(state.hijriOffset);
    return Number.isInteger(val) && val >= -2 && val <= 2 ? val : 0;
}

export function setGlobalHijriOffset(offset) {
    const num = Number(offset);
    if (!Number.isInteger(num) || num < -2 || num > 2) return false;
    const state = loadState();
    state.hijriOffset = num;
    saveState(state);
    return true;
}

export function getEffectiveSchedules() {
    const state = loadState();
    const overrides = state.overrides || {};
    return DEFAULT_SCHEDULES.map((def) => {
        const ov = overrides[def.key] || {};
        return {
            ...def,
            enabled: typeof ov.enabled === 'boolean' ? ov.enabled : true,
            time: typeof ov.time === 'string' && VALID_TIME_RE.test(ov.time) ? ov.time : def.defaultTime,
        };
    });
}

export function setSchedulerOverride(jobKey, { enabled, time }) {
    if (!DEFAULT_SCHEDULES.some((d) => d.key === jobKey)) {
        return { ok: false, error: 'مهمة غير معروفة' };
    }
    const state = loadState();
    state.overrides = state.overrides || {};
    const cur = state.overrides[jobKey] || {};
    if (typeof enabled === 'boolean') cur.enabled = enabled;
    if (time !== undefined) {
        const trimmed = String(time).trim().toUpperCase();
        if (!VALID_TIME_RE.test(trimmed)) {
            return { ok: false, error: 'صيغة الوقت غير صحيحة (مثال: 8:30 PM أو 12:05 AM)' };
        }
        cur.time = trimmed;
    }
    state.overrides[jobKey] = cur;
    saveState(state);
    return { ok: true, schedules: getEffectiveSchedules() };
}

export function getSchedulerSnapshot() {
    const state = loadState();
    return {
        hijriOffset: getGlobalHijriOffset(),
        cursors: state.cursors || {},
        schedules: getEffectiveSchedules(),
    };
}

export function nextRotatedIndex(key, length) {
    if (!length || length <= 0) return 0;
    const state = loadState();
    state.cursors = state.cursors || {};
    const current = Number.isInteger(state.cursors[key]) ? state.cursors[key] : 0;
    const idx = current % length;
    state.cursors[key] = (idx + 1) % length;
    saveState(state);
    return idx;
}

export function claimSeasonKey(seasonKey) {
    const state = loadState();
    state.sentSeasons = state.sentSeasons || {};
    if (state.sentSeasons[seasonKey]) return false;
    state.sentSeasons[seasonKey] = new Date().toISOString();
    const keys = Object.keys(state.sentSeasons);
    if (keys.length > 250) {
        for (const k of keys.slice(0, keys.length - 250)) {
            delete state.sentSeasons[k];
        }
    }
    saveState(state);
    return true;
}
