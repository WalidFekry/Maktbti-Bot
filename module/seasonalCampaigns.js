import moment from 'moment-hijri';

/**
 * Returns a seasonal Islamic campaign message if today matches a major Hijri date/season, otherwise null.
 * Uses moment-hijri (iMonth: 0-based in moment-hijri? Wait: iMonth() is 0-based (0=Muharram..11=Dhul-Hijjah), iDate() is 1-based!).
 * @returns {{ key: string, title: string, message: string } | null}
 */
export function getTodaySeasonalCampaign() {
    const now = moment();
    const hYear = now.iYear();
    const hMonth = now.iMonth() + 1; // 1 = Muharram, 9 = Ramadan, 10 = Shawwal, 12 = Dhul-Hijjah
    const hDay = now.iDate();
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

    // 9 Muharram - Reminder for Ashura fasting
    if (hMonth === 1 && hDay === 9) {
        return {
            key,
            title: 'تذكير بصيام عاشوراء',
            message:
                `📿 <b>تذكير: غداً يوم عاشوراء (10 محرم)</b>\n\n` +
                `قال النبي ﷺ عن صيام يوم عاشوراء: «أحتسب على الله أن يكفّر السنة التي قبله» (رواه مسلم).\n` +
                `لا تفوّت الأجر العظيم وذكّر أهلك وأحبابك 🌿\n\n#بوت_مكتبتي | @maktbti_bot`,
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
                `يمكنك تصميم بطاقة تهنئة بالعيد باسمك من <b>استوديو البطاقات 🎨</b> 🌿\n\n#بوت_مكتبتي | @maktbti_bot`,
        };
    }

    // 1..8 Dhul-Hijjah - First 10 days of Dhul-Hijjah
    if (hMonth === 12 && hDay >= 1 && hDay <= 8) {
        return {
            key,
            title: `عشر ذي الحجة – اليوم ${hDay}`,
            message:
                `🕋 <b>أيام عشر ذي الحجة المباركة – اليوم ${hDay}</b>\n\n` +
                `قال النبي ﷺ: «ما من أيام العمل الصالح فيها أحب إلى الله من هذه الأيام» (رواه البخاري).\n` +
                `أكثروا فيها من التكبير والتهليل والتحميد والصدقة والصيام 🌿\n\n#بوت_مكتبتي | @maktbti_bot`,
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

    return null;
}
