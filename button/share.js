import { saveChatFromCtx } from '../module/database_telegram.js';
import { readChatRecord } from '../module/userPrefs.js';

export async function sendShareMessage(ctx, client, Markup) {
    await saveChatFromCtx(ctx, client);

    const botUser = ctx?.botInfo?.username || 'maktbti_bot';
    const userId = ctx?.from?.id;
    const isPrivate = ctx?.chat?.type === 'private' && userId && /^\d+$/.test(String(userId));
    const shareUrl = isPrivate
        ? `https://t.me/${botUser}?start=ref_${userId}`
        : `https://t.me/${botUser}`;

    const record = isPrivate ? readChatRecord(userId) : null;
    const referrals = record?.referrals || 0;

    const shareText =
        '🌿 أنصحك بتجربة بوت مكتبتي | Maktbti\n' +
        'رفيق المسلم اليومي: قرآن وتفسير وختمة، 1000 حديث صحيح، 300 قصة موثقة، أذكار بالعدّاد، مواقيت الصلاة والضحى، صيام تطوعي ذكي، وبطاقات دعوية 🕌';

    const tgShareLink = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareText)}`;

    let message =
        `<b>🔃 مشاركة بوت مكتبتي | Maktbti 🌿</b>\n\n` +
        `قال النبي ﷺ: «مَنْ دَلَّ عَلَى خَيْرٍ فَلَهُ مِثْلُ أَجْرِ فَاعِلِهِ» (رواه مسلم).\n\n` +
        `انشر البوت بين أهلك وأصدقائك ومجموعاتك ليكون صدقة جارية لك في كل آية وذكر وحديث يُقرأ بسببه 🤍\n\n` +
        `🔗 <b>رابط البوت الخاص بك:</b>\n${shareUrl}\n`;

    if (isPrivate) {
        message += `\n🤝 عدد من انضموا عبر رابطك: <b>${referrals}</b> <i>(يفتح لك وسام «دالّ على الخير»)</i>`;
    }

    const keyboard = Markup.inlineKeyboard([
        [Markup.button.url('📤 مشاركة فورية في تيليجرام', tgShareLink)],
        [
            Markup.button.switchToChat('⚡ مشاركة آية أو حديث في محادثة', ''),
            Markup.button.callback('💝 إهداء ذكر / صدقة جارية', 'sadaqah_card'),
        ],
        [
            Markup.button.callback('عن البوت ℹ️', 'info'),
            Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start'),
        ],
    ]);

    await ctx.reply(message, {
        parse_mode: 'HTML',
        reply_markup: keyboard.reply_markup,
        disable_web_page_preview: true,
    });
}

export default async function shareButton(client, Markup) {
    client.action('share', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await sendShareMessage(ctx, client, Markup);
    });
}
