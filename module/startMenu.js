/**
 * Builds the main bot inline keyboard shared across start commands, buttons, and scenes.
 * @param {import('telegraf').Markup} Markup
 * @returns {ReturnType<import('telegraf').Markup['inlineKeyboard']>}
 */
export default function createStartKeyboard(Markup) {
    return Markup.inlineKeyboard([
        [Markup.button.callback('قرآن كريم 📖', 'quran'), Markup.button.callback('قراءة وبحث القرآن 🔍', 'quran_reader')],
        [Markup.button.callback('ختمة القرآن 🎯', 'khatma'), Markup.button.callback('مواقيت الصلاة 🕌', 'prayer_times')],
        [Markup.button.callback('حصن المسلم 🏰', 'hisnmuslim'), Markup.button.callback('أذكار الصباح والمساء ☀️', 'adhkar_routine')],
        [Markup.button.callback('المسبحة الإلكترونية 📿', 'tasbeeh'), Markup.button.callback('أدعية حسب حالتك 🤲', 'duas_mood')],
        [Markup.button.callback('أذكار 📿', 'adhkar'), Markup.button.callback('الأحاديث النبوية 📜', 'hadith')],
        [Markup.button.callback('قصص الأنبياء والصحابة 📚', 'stories'), Markup.button.callback('آية وتفسير 🌾', 'tafseer')],
        [Markup.button.callback('صمّم بطاقة قرآنية 🎨', 'card_studio'), Markup.button.callback('فتاوى ابن باز 🔊', 'fatwas')],
        [Markup.button.callback('الرقية الشرعية 🌸', 'roqia'), Markup.button.callback('أسماء الله الحسنى 🌿', 'Names_Of_Allah')],
        [Markup.button.callback('التاريخ الهجري 📅', 'Hijri'), Markup.button.callback('المناسبات الإسلامية 🌙', 'islamic_countdown')],
        [Markup.button.callback('فيديو 🎥', 'video'), Markup.button.callback('صور 🖼️', 'photo')],
        [Markup.button.callback('اسئلة دينية ⁉️', 'question'), Markup.button.callback('سنن الجمعة 🕌', 'friday_sunan')],
        [Markup.button.callback('حاسبة الزكاة 💰', 'zakat'), Markup.button.callback('مفضلتي ⭐', 'favorites')],
        [Markup.button.callback('مقاصد السور 📌', 'surah_overview'), Markup.button.callback('المهمة اليومية 🎯', 'daily_mission')],
        [Markup.button.callback('إعدادات الإشعارات ⚙️', 'notification_settings'), Markup.button.callback('معلومات حول البوت ℹ️', 'info')],
        [Markup.button.callback('مشاركة البوت 🔃', 'share')],
    ]);
}
