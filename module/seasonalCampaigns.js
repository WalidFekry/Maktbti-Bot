import { getHijriParts } from './smartCalendar.js';

/**
 * Returns a seasonal Islamic campaign message if today matches a major Hijri date/season, otherwise null.
 * Respects the global moon-sighting offset (getGlobalHijriOffset) via smartCalendar.js.
 * @returns {{ key: string, title: string, message: string } | null}
 */
export function getTodaySeasonalCampaign() {
    const { hYear, hMonth, hDay } = getHijriParts();
    const key = `${hYear}-${hMonth}-${hDay}`;

    // 1 Muharram - Islamic New Year
    if (hMonth === 1 && hDay === 1) {
        return {
            key,
            title: 'رأس السنة الهجرية',
            message:
                `🌙 <b>عام هجري مبارك (${hYear} هـ)</b>\n\n` +
                `نسأل الله أن يجعله عام خير وبركة وهداية وتوفيق لكم ولأهلكم.\n` +
                `ابدأ عامك الجديد بتجديد النية والمحافظة على وردك اليومي من القرآن والأذكار 🌿\n\n#بوت_مكتبتي | @maktbti_bot`,
        };
    }

    // 8 Muharram - Eve of Tasua & Ashura
    if (hMonth === 1 && hDay === 8) {
        return {
            key,
            title: 'تذكير بصيام تاسوعاء وعاشوراء',
            message:
                `📿 <b>تذكير: غداً يوم تاسوعاء (9 محرم) ويليه عاشوراء (10 محرم)</b>\n\n` +
                `قال النبي ﷺ عن صيام يوم عاشوراء: «أحتسب على الله أن يكفّر السنة التي قبله» (رواه مسلم)، ويُستحب صيام التاسع معه.\n` +
                `لا تفوّت الأجر العظيم وذكّر أهلك وأحبابك 🌿\n\n#بوت_مكتبتي | @maktbti_bot`,
        };
    }

    // 1 Sha'ban - Month of Sha'ban
    if (hMonth === 8 && hDay === 1) {
        return {
            key,
            title: 'دخول شهر شعبان',
            message:
                `🌙 <b>أهلاً بشهر شعبان – بوابة رمضان المبارك</b>\n\n` +
                `كان النبي ﷺ يُكثر من الصيام في شعبان وقال: «ذلك شهر يغفل الناس عنه بين رجب ورمضان، وهو شهر تُرفع فيه الأعمال إلى رب العالمين» (رواه النسائي وحسّنه الألباني).\n` +
                `هيّئ قلبك ووردك القرآني من اليوم لاستقبال رمضان 🌿\n\n#بوت_مكتبتي | @maktbti_bot`,
        };
    }

    // 23 Sha'ban - 7 days before Ramadan prep
    if (hMonth === 8 && hDay === 23) {
        return {
            key,
            title: 'استعد لشهر رمضان',
            message:
                `🌙 <b>أيام قليلة تفصلنا عن شهر رمضان المبارك!</b>\n\n` +
                `رتّب خطة ختمتك من الآن في <b>رفيق ختمة القرآن</b> أو أنشئ <b>ختمة جماعية</b> مع عائلتك 🌿\n\n#بوت_مكتبتي | @maktbti_bot`,
        };
    }

    // 1 Ramadan
    if (hMonth === 9 && hDay === 1) {
        return {
            key,
            title: 'بداية شهر رمضان المبارك',
            message:
                `🌙 <b>رمضان مبارك!</b>\n\n` +
                `الحمد لله الذي بلّغنا شهر القرآن والرحمة والمغفرة.\n` +
                `ابدأ اليوم خطتك في <b>رفيق ختمة القرآن</b> واجعل لكل يوم ورداً ثابتاً لا ينقطع 🌿\n\n#بوت_مكتبتي | @maktbti_bot`,
        };
    }

    // Last 10 nights of Ramadan (21..29 Ramadan)
    if (hMonth === 9 && hDay >= 21 && hDay <= 29) {
        const isOdd = hDay % 2 === 1;
        return {
            key,
            title: `العشر الأواخر – ${hDay} رمضان`,
            message:
                `🌙 <b>العشر الأواخر من رمضان – اليوم ${hDay}</b>${isOdd ? ' (ليلة وترية مباركة)' : ''}\n\n` +
                `أكثروا من الدعاء النبوي العظيم:\n` +
                `<b>«اللَّهُمَّ إِنَّكَ عَفُوٌّ تُحِبُّ العَفْوَ فَاعْفُ عَنِّي»</b>\n\n` +
                `اغتنم ساعات الليل بالقيام والقرآن والصدقة 🌿\n\n#بوت_مكتبتي | @maktbti_bot`,
        };
    }

    // 1 Shawwal - Eid Al-Fitr
    if (hMonth === 10 && hDay === 1) {
        return {
            key,
            title: 'عيد الفطر المبارك',
            message:
                `🎉 <b>عيد فطر مبارك!</b>\n\n` +
                `تقبّل الله منا ومنكم صالح الأعمال، وأعاده الله علينا وعليكم بالخير واليُمن والبركات.\n` +
                `ℹ️ يوم العيد يوم فرح وشكر ويحرم صيامه إجماعاً. يمكنك تصميم بطاقة تهنئة باسمك من <b>استوديو البطاقات 🎨</b> 🌿\n\n#بوت_مكتبتي | @maktbti_bot`,
        };
    }

    // 2 Shawwal - Six days of Shawwal
    if (hMonth === 10 && hDay === 2) {
        return {
            key,
            title: 'فضل صيام الست من شوال',
            message:
                `🌿 <b>فرصة عظيمة بعد العيد: صيام الست من شوال</b>\n\n` +
                `قال النبي ﷺ: «من صام رمضان ثم أتبعه ستاً من شوال كان كصيام الدهر» (رواه مسلم).\n` +
                `يمكنك صيامها متتابعة أو متفرقة خلال شهر شوال 🌿\n\n#بوت_مكتبتي | @maktbti_bot`,
        };
    }

    // 1..8 Dhul-Hijjah - First 10 days of Dhul-Hijjah
    if (hMonth === 12 && hDay >= 1 && hDay <= 8) {
        const extra =
            hDay === 8
                ? '\n\n⛰️ <b>تذكير هام:</b> غداً يوم عرفة (9 ذي الحجة)، فلا تنسَ تبييت نية الصيام الليلة!'
                : '';
        return {
            key,
            title: `عشر ذي الحجة – اليوم ${hDay}`,
            message:
                `🕋 <b>أيام عشر ذي الحجة المباركة – اليوم ${hDay}</b>\n\n` +
                `قال النبي ﷺ: «ما من أيام العمل الصالح فيها أحب إلى الله من هذه الأيام» (رواه البخاري).\n` +
                `أكثروا فيها من التكبير والتهليل والتحميد والصدقة والصيام 🌿${extra}\n\n#بوت_مكتبتي | @maktbti_bot`,
        };
    }

    // 9 Dhul-Hijjah - Day of Arafah
    if (hMonth === 12 && hDay === 9) {
        return {
            key,
            title: 'يوم عرفة',
            message:
                `⛰️ <b>يوم عرفة – خير يوم طلعت عليه الشمس</b>\n\n` +
                `• صيامه يكفّر السنة الماضية والباقية (رواه مسلم).\n` +
                `• خير الدعاء دعاء يوم عرفة: <b>«لا إله إلا الله وحده لا شريك له، له الملك وله الحمد وهو على كل شيء قدير»</b>.\n\n` +
                `لا تنسَ نفسك وأهلك والمسلمين من صالح الدعاء 🌿\n\n#بوت_مكتبتي | @maktbti_bot`,
        };
    }

    // 10 Dhul-Hijjah - Eid Al-Adha
    if (hMonth === 12 && hDay === 10) {
        return {
            key,
            title: 'عيد الأضحى المبارك',
            message:
                `🐑 <b>عيد أضحى مبارك!</b>\n\n` +
                `تقبّل الله طاعاتكم وأضاحيكم، ودامت أفراحكم بالخير والبركة.\n` +
                `الله أكبر الله أكبر لا إله إلا الله، الله أكبر الله أكبر ولله الحمد 🌿\n\n#بوت_مكتبتي | @maktbti_bot`,
        };
    }

    // 11..13 Dhul-Hijjah - Ayyam al-Tashreeq
    if (hMonth === 12 && hDay >= 11 && hDay <= 13) {
        return {
            key,
            title: `أيام التشريق – ${hDay} ذي الحجة`,
            message:
                `🕋 <b>أيام التشريق المباركة (${hDay} ذي الحجة)</b>\n\n` +
                `قال النبي ﷺ: «أيام التشريق أيام أكل وشرب وذكر لله عز وجل» (رواه مسلم).\n` +
                `• أكثروا من التكبير دبر الصلوات المكتوبة.\n` +
                `• ⚠️ تنبيه شرعي: يُنهى عن صيام أيام التشريق (11، 12، 13 ذي الحجة) لغير المتمتع والقارن الفاقد للهدي 🌿\n\n#بوت_مكتبتي | @maktbti_bot`,
        };
    }

    return null;
}
