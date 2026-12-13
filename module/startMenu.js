/**
 * Builds the main bot inline keyboard shared across start commands, buttons, and scenes.
 * @param {import('telegraf').Markup} Markup
 * @returns {ReturnType<import('telegraf').Markup['inlineKeyboard']>}
 */
export default function createStartKeyboard(Markup) {
    return Markup.inlineKeyboard([
        [Markup.button.callback('قرآن كريم 📖', 'quran'), Markup.button.callback('حصن المسلم 🏰', 'hisnmuslim')],
        [Markup.button.callback('أذكار 📿', 'adhkar'), Markup.button.callback('بطاقات 🎴', 'albitaqat')],
        [Markup.button.callback('فيديو 🎥', 'video'), Markup.button.callback('صور 🖼️', 'photo')],
        [Markup.button.callback('آية وتفسير 🌾', 'tafseer'), Markup.button.callback('أسماء الله الحسنى ✨', 'Names_Of_Allah')],
        [Markup.button.callback('التاريخ الهجري 📅', 'Hijri'), Markup.button.callback('فتاوى ابن باز 🔊', 'fatwas')],
        [Markup.button.callback('الرقية الشرعية 🌸', 'roqia'), Markup.button.callback('اسئلة دينية ⁉️', 'question')],
        [Markup.button.callback('معلومات حول البوت ℹ️', 'info'), Markup.button.callback('مشاركة البوت 🔃', 'share')],
    ]);
}
