import moment from 'moment-hijri';
import { getGlobalHijriOffset } from './schedulerState.js';

/**
 * Returns a moment-hijri instance adjusted by user or global moon-sighting offset (-1, 0, +1 days).
 * @param {number|null} [userOffset=null]
 * @param {Date|moment.Moment|null} [baseDate=null]
 */
export function getAdjustedHijriMoment(userOffset = null, baseDate = null) {
    const offset = Number.isInteger(userOffset) ? userOffset : getGlobalHijriOffset();
    const m = baseDate ? moment(baseDate) : moment();
    return offset !== 0 ? m.clone().add(offset, 'days') : m.clone();
}

export function getHijriParts(userOffset = null, baseDate = null) {
    const m = getAdjustedHijriMoment(userOffset, baseDate);
    return {
        m,
        hYear: m.iYear(),
        hMonth: m.iMonth() + 1, // 1=Muharram .. 12=Dhul-Hijjah
        hDay: m.iDate(),
        hijriFormatted: m.clone().locale('ar-SA').format('iD iMMMM iYYYY'),
        hijriShort: m.clone().locale('ar-SA').format('iYYYY/iM/iD'),
    };
}

/**
 * Strict Sharia guard: returns true on days when fasting is prohibited.
 * - 1 Shawwal (Eid al-Fitr)
 * - 10 Dhul-Hijjah (Eid al-Adha)
 * - 11, 12, 13 Dhul-Hijjah (Ayyam al-Tashreeq)
 */
export function isFastingProhibited(hMonth, hDay) {
    if (hMonth === 10 && hDay === 1) return { prohibited: true, reason: 'عيد الفطر المبارك (يحرم صيامه إجماعاً)' };
    if (hMonth === 12 && hDay === 10) return { prohibited: true, reason: 'عيد الأضحى المبارك (يحرم صيامه إجماعاً)' };
    if (hMonth === 12 && (hDay === 11 || hDay === 12 || hDay === 13)) {
        return { prohibited: true, reason: 'أيام التشريق (أيام أكل وشرب وذكر لله، يُنهى عن صيامها)' };
    }
    return { prohibited: false, reason: null };
}

/**
 * Checks if a Hijri date is one of the White Days (13, 14, 15) excluding 13 Dhul-Hijjah (Tashreeq).
 */
export function isAllowedWhiteDay(hMonth, hDay) {
    if (hMonth === 9) return false; // Already Ramadan
    if (isFastingProhibited(hMonth, hDay).prohibited) return false;
    return hDay === 13 || hDay === 14 || hDay === 15;
}

/**
 * Computes tomorrow's voluntary fasting reminder (designed to be sent the evening BEFORE so users intend fasting before Fajr).
 * Guarantees ZERO reminders for prohibited fasting days (Eid al-Fitr, Eid al-Adha, Ayyam al-Tashreeq) or during Ramadan.
 * @param {number|null} [userOffset=null]
 * @returns {{ key: string, title: string, tags: string[], message: string } | null}
 */
export function getTomorrowFastingReminder(userOffset = null) {
    const tomorrowGreg = moment().add(1, 'days');
    const dow = tomorrowGreg.day(); // 0=Sun, 1=Mon, 4=Thu, 5=Fri, 6=Sat
    const { hYear, hMonth, hDay, hijriFormatted } = getHijriParts(userOffset, tomorrowGreg);

    // 1. Strict Sharia guard — NEVER remind to fast on Eid or Ayyam al-Tashreeq
    if (isFastingProhibited(hMonth, hDay).prohibited) return null;

    // 2. Skip voluntary fasting reminders during Ramadan (obligatory fast) or Day of Doubt (30 Sha'ban)
    if (hMonth === 9) return null;
    if (hMonth === 8 && hDay === 30) return null;

    const tags = [];
    let headline = '';
    let virtue = '';

    if (hMonth === 12 && hDay === 9) {
        tags.push('يوم عرفة');
        headline = '⛰️ تذكير ليلة عرفة: غداً صيام يوم عرفة (9 ذي الحجة)';
        virtue = 'قال النبي ﷺ: «صيام يوم عرفة أحتسب على الله أن يكفّر السنة التي قبله والسنة التي بعده» (رواه مسلم).';
    } else if (hMonth === 1 && hDay === 10) {
        tags.push('يوم عاشوراء');
        headline = '📿 تذكير: غداً يوم عاشوراء (10 محرم)';
        virtue = 'قال النبي ﷺ: «صيام يوم عاشوراء أحتسب على الله أن يكفّر السنة التي قبله» (رواه مسلم).';
    } else if (hMonth === 1 && hDay === 9) {
        tags.push('يوم تاسوعاء');
        headline = '📿 تذكير: غداً يوم تاسوعاء (9 محرم) ويليه عاشوراء';
        virtue = 'يُستحب صيام التاسع مع العاشر لقوله ﷺ: «لئن بقيتُ إلى قابل لأصومنَّ التاسع» (رواه مسلم).';
    } else if (isAllowedWhiteDay(hMonth, hDay)) {
        tags.push(`الأيام البيض (${hDay})`);
        if (dow === 1) tags.push('الإثنين');
        if (dow === 4) tags.push('الخميس');
        headline = `🌕 تذكير: غداً من الأيام البيض (${hijriFormatted} هـ)`;
        virtue =
            'أوصى النبي ﷺ بصيام ثلاثة أيام من كل شهر، وقال: «صوم ثلاثة أيام من كل شهر صوم الدهر كله» (متفق عليه).' +
            (hMonth === 12 && hDay === 14
                ? '\nℹ️ تنبيه: يوم 13 ذي الحجة من أيام التشريق المنهي عن صيامها، فيُصام 14 و15 ويمكن إكمال الثالث بـ 16 أو أي يوم آخر من الشهر.'
                : '');
    } else if (dow === 1 || dow === 4) {
        const dayName = dow === 1 ? 'الإثنين' : 'الخميس';
        tags.push(dayName);
        headline = `🌙 تذكير ليلة ${dayName}: غداً صيام التطوع (${hijriFormatted} هـ)`;
        virtue =
            'قال النبي ﷺ: «تُعرض الأعمال يوم الإثنين والخميس، فأحبُّ أن يُعرض عملي وأنا صائم» (رواه الترمذي وصححه الألباني).';
    } else if (hMonth === 10 && hDay === 2) {
        tags.push('الست من شوال');
        headline = '🌿 تذكير: تبدأ غداً فرصة صيام الست من شوال';
        virtue = 'قال النبي ﷺ: «من صام رمضان ثم أتبعه ستاً من شوال كان كصيام الدهر» (رواه مسلم).';
    } else {
        return null;
    }

    const key = `fasting_${hYear}-${hMonth}-${hDay}`;
    const message =
        `<b>${headline}</b>\n\n` +
        `${virtue}\n\n` +
        `🤲 بيّت النية من الليل، وذكّر أهلك وأحبابك فالدال على الخير كفاعله 🌿\n` +
        `<i>(التاريخ الهجري محسوب فلكياً وقد يختلف يوماً حسب رؤية الهلال في بلدك)</i>\n\n` +
        `#بوت_مكتبتي | @maktbti_bot`;

    return { key, title: headline, tags, message };
}

/**
 * Lists the next upcoming recommended voluntary fasting days (skipping Ramadan and all prohibited days).
 * @param {number|null} [userOffset=null]
 * @param {number} [limit=6]
 */
export function getUpcomingFastingDays(userOffset = null, limit = 6) {
    const results = [];
    const today = moment().startOf('day');

    for (let d = 0; d <= 45 && results.length < limit; d++) {
        const cur = today.clone().add(d, 'days');
        const dow = cur.day();
        const { hMonth, hDay, hijriFormatted } = getHijriParts(userOffset, cur);

        if (isFastingProhibited(hMonth, hDay).prohibited) continue;
        if (hMonth === 9) continue;
        if (hMonth === 8 && hDay === 30) continue;

        const labels = [];
        if (hMonth === 12 && hDay === 9) labels.push('يوم عرفة ⛰️');
        if (hMonth === 1 && hDay === 9) labels.push('تاسوعاء 📿');
        if (hMonth === 1 && hDay === 10) labels.push('عاشوراء 📿');
        if (isAllowedWhiteDay(hMonth, hDay)) labels.push(`الأيام البيض (${hDay}) 🌕`);
        if (dow === 1) labels.push('الإثنين 🌙');
        if (dow === 4) labels.push('الخميس 🌙');

        if (labels.length > 0) {
            results.push({
                daysAway: d,
                label: labels.join(' + '),
                hijriDate: hijriFormatted,
                gregDate: cur.clone().locale('en').format('YYYY/M/D'),
                dayNameAr: cur.clone().locale('ar-SA').format('dddd'),
            });
        }
    }

    return results;
}
