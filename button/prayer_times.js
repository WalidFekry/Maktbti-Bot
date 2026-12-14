import fs from 'fs-extra';
import path from 'path';
import { Coordinates, CalculationMethod, PrayerTimes, SunnahTimes, Prayer } from 'adhan';
import { saveChatFromCtx } from '../module/database_telegram.js';
import { readChatRecord, updateChatRecord } from '../module/userPrefs.js';
import { safeEditOrReply } from '../module/uiHelpers.js';

export const cities = fs.readJsonSync(path.join(path.resolve(), './files/json/cities.json'));
const CITY_MAP = new Map(cities.map((c) => [c.key, c]));
const CITIES_PER_PAGE = 12;

const PRAYER_NAMES_AR = {
    [Prayer.Fajr]: 'الفجر',
    [Prayer.Sunrise]: 'الشروق',
    [Prayer.Dhuhr]: 'الظهر',
    [Prayer.Asr]: 'العصر',
    [Prayer.Maghrib]: 'المغرب',
    [Prayer.Isha]: 'العشاء',
};

export function getCityByKey(key) {
    return CITY_MAP.get(key) || null;
}

function getCalculationParams(methodName) {
    const fn = CalculationMethod[methodName];
    return typeof fn === 'function' ? fn() : CalculationMethod.MuslimWorldLeague();
}

function formatTime(date, timeZone) {
    try {
        return new Intl.DateTimeFormat('ar-EG', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: true,
            timeZone,
        }).format(date);
    } catch {
        return date.toTimeString().slice(0, 5);
    }
}

export function computePrayerSchedule(city, now = new Date()) {
    const coords = new Coordinates(city.lat, city.lng);
    const params = getCalculationParams(city.method);
    const pt = new PrayerTimes(coords, now, params);
    const sunnah = new SunnahTimes(pt);

    const duhaStart = new Date(pt.sunrise.getTime() + 20 * 60 * 1000);
    const duhaEnd = new Date(pt.dhuhr.getTime() - 10 * 60 * 1000);

    const nextPrayer = pt.nextPrayer(now);
    let nextName = PRAYER_NAMES_AR[nextPrayer];
    let nextTime = nextPrayer !== Prayer.None ? pt.timeForPrayer(nextPrayer) : null;

    if (!nextTime) {
        const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
        const ptTomorrow = new PrayerTimes(coords, tomorrow, params);
        nextName = 'الفجر (غداً)';
        nextTime = ptTomorrow.fajr;
    }

    const diffMins = Math.max(0, Math.round((nextTime.getTime() - now.getTime()) / 60000));
    const hrs = Math.floor(diffMins / 60);
    const mins = diffMins % 60;
    const countdown = hrs > 0 ? `${hrs} ساعة و ${mins} دقيقة` : `${mins} دقيقة`;

    return {
        raw: { pt, sunnah, duhaStart, duhaEnd },
        fajr: formatTime(pt.fajr, city.tz),
        sunrise: formatTime(pt.sunrise, city.tz),
        duhaStart: formatTime(duhaStart, city.tz),
        duhaEnd: formatTime(duhaEnd, city.tz),
        dhuhr: formatTime(pt.dhuhr, city.tz),
        asr: formatTime(pt.asr, city.tz),
        maghrib: formatTime(pt.maghrib, city.tz),
        isha: formatTime(pt.isha, city.tz),
        middleOfNight: formatTime(sunnah.middleOfTheNight, city.tz),
        lastThirdOfNight: formatTime(sunnah.lastThirdOfTheNight, city.tz),
        nextName,
        countdown,
    };
}

function buildCityPage(page, Markup) {
    const totalPages = Math.max(1, Math.ceil(cities.length / CITIES_PER_PAGE));
    const safePage = Math.max(1, Math.min(page, totalPages));
    const slice = cities.slice((safePage - 1) * CITIES_PER_PAGE, safePage * CITIES_PER_PAGE);

    const rows = [];
    for (let i = 0; i < slice.length; i += 2) {
        const pair = [Markup.button.callback(slice[i].name, `prayer_city_${slice[i].key}`)];
        if (slice[i + 1]) {
            pair.push(Markup.button.callback(slice[i + 1].name, `prayer_city_${slice[i + 1].key}`));
        }
        rows.push(pair);
    }

    const nav = [];
    if (safePage > 1) nav.push(Markup.button.callback('➡️ السابق', `prayer_page_${safePage - 1}`));
    if (safePage < totalPages) nav.push(Markup.button.callback('التالي ⬅️', `prayer_page_${safePage + 1}`));
    if (nav.length) rows.push(nav);

    rows.push([Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')]);

    return {
        message: `<b>🕌 اختر مدينتك لعرض مواقيت الصلاة والسنن المؤقتة (${cities.length} مدينة)</b>\n📄 صفحة ${safePage} من ${totalPages}:`,
        keyboard: Markup.inlineKeyboard(rows),
    };
}

function renderPrayerMessage(city, Markup) {
    const s = computePrayerSchedule(city);
    const message =
        `<b>🕌 مواقيت الصلاة والسنن – ${city.name}</b>\n\n` +
        `🌅 الفجر: <b>${s.fajr}</b>\n` +
        `☀️ الشروق: <b>${s.sunrise}</b>\n` +
        `🕛 الظهر: <b>${s.dhuhr}</b>\n` +
        `🌤️ العصر: <b>${s.asr}</b>\n` +
        `🌇 المغرب: <b>${s.maghrib}</b>\n` +
        `🌙 العشاء: <b>${s.isha}</b>\n\n` +
        `🌿 <b>أوقات السنن المؤقتة اليوم:</b>\n` +
        `• ☀️ صلاة الضحى: <b>${s.duhaStart}</b> – <b>${s.duhaEnd}</b>\n` +
        `• 🌌 منتصف الليل: <b>${s.middleOfNight}</b>\n` +
        `• 🌠 بداية الثلث الأخير (قيام الليل): <b>${s.lastThirdOfNight}</b>\n\n` +
        `⏳ الصلاة القادمة: <b>${s.nextName}</b> (متبقي <b>${s.countdown}</b>)`;

    const keyboard = Markup.inlineKeyboard([
        [
            Markup.button.callback('🔄 تحديث الوقت', `prayer_city_${city.key}`),
            Markup.button.callback('🌍 تغيير المدينة', 'prayer_choose_city'),
        ],
        [
            Markup.button.callback('⚙️ تفعيل تنبيه الضحى والقيام', 'notification_settings'),
            Markup.button.callback('🕌 عباداتي اليوم', 'worship_hub'),
        ],
        [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
    ]);

    return { message, keyboard };
}

function renderSunnahTimesMessage(city, Markup) {
    const s = computePrayerSchedule(city);
    const message =
        `<b>⏰ مُنبه السنن المؤقتة – ${city.name}</b>\n\n` +
        `☀️ <b>صلاة الضحى (صلاة الأوابين):</b>\n` +
        `تبدأ <b>${s.duhaStart}</b> وتنتهي قبل الظهر في <b>${s.duhaEnd}</b>.\n\n` +
        `🌙 <b>صلاة الوتر:</b>\n` +
        `تبدأ بعد صلاة العشاء (<b>${s.isha}</b>) وحتى أذان الفجر.\n\n` +
        `🌌 <b>منتصف الليل الشرعي:</b> <b>${s.middleOfNight}</b>\n` +
        `🌠 <b>بداية الثلث الأخير من الليل (قيام الليل):</b> <b>${s.lastThirdOfNight}</b>\n\n` +
        `💡 يمكنك تفعيل تذكيرات الضحى والوتر وقيام الليل التلقائية حسب توقيت مدينتك من <b>إعدادات الإشعارات ⚙️</b>.`;

    const keyboard = Markup.inlineKeyboard([
        [
            Markup.button.callback('⚙️ ضبط تنبيهات الضحى والقيام', 'notification_settings'),
            Markup.button.callback('🌍 تغيير المدينة', 'prayer_choose_city'),
        ],
        [
            Markup.button.callback('🕌 كل مواقيت الصلاة', `prayer_city_${city.key}`),
            Markup.button.callback('🔙 عباداتي اليوم', 'worship_hub'),
        ],
        [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
    ]);

    return { message, keyboard };
}

export default async function prayerTimesButton(client, Markup) {
    client.action('prayer_times', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const record = readChatRecord(ctx?.chat?.id);
        const savedCity = record?.prayerCity ? getCityByKey(record.prayerCity) : null;

        if (savedCity) {
            const { message, keyboard } = renderPrayerMessage(savedCity, Markup);
            await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
        } else {
            const { message, keyboard } = buildCityPage(1, Markup);
            await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
        }
    });

    client.action('prayer_sunnah_times', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const record = readChatRecord(ctx?.chat?.id);
        const savedCity = record?.prayerCity ? getCityByKey(record.prayerCity) : null;

        if (savedCity) {
            const { message, keyboard } = renderSunnahTimesMessage(savedCity, Markup);
            await safeEditOrReply(ctx, message, keyboard);
        } else {
            const { message, keyboard } = buildCityPage(1, Markup);
            await safeEditOrReply(ctx, message, keyboard);
        }
    });

    client.action('prayer_choose_city', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const { message, keyboard } = buildCityPage(1, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action(/^prayer_page_(\d+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const { message, keyboard } = buildCityPage(Number(ctx.match[1]), Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action(/^prayer_city_([a-z]+)$/, async (ctx) => {
        const city = getCityByKey(ctx.match[1]);
        if (!city) return;

        await saveChatFromCtx(ctx, client);
        updateChatRecord(ctx?.chat?.id, (data) => {
            data.prayerCity = city.key;
        });

        await ctx.answerCbQuery(`✅ ${city.name}`).catch(() => {});
        const { message, keyboard } = renderPrayerMessage(city, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });
}
