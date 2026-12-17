/**
 * Builds the main bot inline keyboard shared across start commands, buttons, and scenes.
 * @param {import('telegraf').Markup} Markup
 * @returns {ReturnType<import('telegraf').Markup['inlineKeyboard']>}
 */
export default function createStartKeyboard(Markup) {
    return Markup.inlineKeyboard([
        [Markup.button.callback('عباداتي اليوم 🕌', 'worship_hub'), Markup.button.callback('تعلّم الإسلام 📖', 'learning_hub'), Markup.button.callback('المجتمع والختمات 🤝', 'community_hub')],
        [Markup.button.callback('قرآن كريم 📖', 'quran'), Markup.button.callback('قراءة القرآن 🔍', 'quran_reader'), Markup.button.callback('ختمة القرآن 🎯', 'khatma')],
        [Markup.button.callback('مقاصد السور 📌', 'surah_overview'), Markup.button.callback('آية وتفسير 🌾', 'tafseer'), Markup.button.callback('مواقيت الصلاة 🕌', 'prayer_times')],
        [Markup.button.callback('حصن المسلم 🏰', 'hisnmuslim'), Markup.button.callback('أذكار الصباح ☀️', 'adhkar_routine'), Markup.button.callback('المسبحة 📿', 'tasbeeh')],
        [Markup.button.callback('أذكار 📿', 'adhkar'), Markup.button.callback('أدعية لحالتك 🤲', 'duas_mood'), Markup.button.callback('الرقية الشرعية 🌸', 'roqia')],
        [Markup.button.callback('الأحاديث 📜', 'hadith'), Markup.button.callback('قصص إسلامية 📚', 'stories'), Markup.button.callback('فتاوى ابن باز 🔊', 'fatwas')],
        [Markup.button.callback('أسماء الله 🌿', 'Names_Of_Allah'), Markup.button.callback('صمّم بطاقة 🎨', 'card_studio'), Markup.button.callback('بطاقات تهنئة 🎉', 'greeting_cards')],
        [Markup.button.callback('التاريخ الهجري 📅', 'Hijri'), Markup.button.callback('المناسبات 🌙', 'islamic_countdown'), Markup.button.callback('سنن الجمعة 🕌', 'friday_sunan')],
        [Markup.button.callback('فيديو 🎥', 'video'), Markup.button.callback('صور 🖼️', 'photo'), Markup.button.callback('اقتباس 💬', 'quote')],
        [Markup.button.callback('أسئلة دينية ⁉️', 'question'), Markup.button.callback('المهمة اليومية 🎯', 'daily_mission'), Markup.button.callback('أوسمتي 🏅', 'my_achievements')],
        [Markup.button.callback('حاسبة الزكاة 💰', 'zakat'), Markup.button.callback('مفضلتي ⭐', 'favorites'), Markup.button.callback('الإشعارات ⚙️', 'notification_settings')],
        [Markup.button.callback('عن البوت ℹ️', 'info'), Markup.button.callback('مشاركة البوت 🔃', 'share')],
        [Markup.button.callback('➕ أضف البوت لقناتك أو مجموعتك', 'add_to_chat')],
    ]);
}
