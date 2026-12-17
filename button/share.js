import { saveChatFromCtx } from '../module/database_telegram.js';
import { readChatRecord } from '../module/userPrefs.js';
import { safeEditOrReply } from '../module/uiHelpers.js';

export function buildAddToChatLinks(ctx) {
    const botUser = ctx?.botInfo?.username || 'maktbti_bot';
    return {
        botUser,
        addGroupUrl: `https://t.me/${botUser}?startgroup=true&admin=post_messages+delete_messages`,
        addChannelUrl: `https://t.me/${botUser}?startchannel=true&admin=post_messages+edit_messages+delete_messages`,
    };
}

export const DEFAULT_SHARE_TEXT =
    '🌿 أنصحك بتجربة بوت مكتبتي | Maktbti\n' +
    'رفيق المسلم اليومي: قرآن وتفسير وختمة، 1000 حديث صحيح، 300 قصة موثقة، أذكار بالعدّاد، مواقيت الصلاة والضحى، صيام تطوعي ذكي، وبطاقات دعوية 🕌';

/**
 * Builds the user's personal referral URL and direct share links for Telegram, WhatsApp, and Facebook.
 * @param {object} ctx - Telegraf context
 * @param {string} [customText] - Optional custom share text
 */
export function buildShareLinks(ctx, customText = DEFAULT_SHARE_TEXT) {
    const botUser = ctx?.botInfo?.username || 'maktbti_bot';
    const userId = ctx?.from?.id;
    const isPrivate = ctx?.chat?.type === 'private' && userId && /^\d+$/.test(String(userId));
    const shareUrl = isPrivate
        ? `https://t.me/${botUser}?start=ref_${userId}`
        : `https://t.me/${botUser}`;

    const fullTextWithUrl = `${customText}\n\n${shareUrl}`;

    return {
        botUser,
        userId,
        isPrivate,
        shareUrl,
        tgShareLink: `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(customText)}`,
        waShareLink: `https://wa.me/?text=${encodeURIComponent(fullTextWithUrl)}`,
        fbShareLink: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}&quote=${encodeURIComponent(customText)}`,
    };
}

/**
 * Builds inline keyboard rows for quick sharing on Telegram, WhatsApp, and Facebook.
 */
export function buildSocialShareRows(Markup, { tgShareLink, waShareLink, fbShareLink }) {
    return [
        [Markup.button.url('📤 مشاركة في تيليجرام', tgShareLink)],
        [
            Markup.button.url('💬 مشاركة في واتساب', waShareLink),
            Markup.button.url('📘 مشاركة في فيسبوك', fbShareLink),
        ],
    ];
}

function getReferralStatusLine(referrals) {
    if (referrals >= 20) {
        return `👑 عدد من انضموا عبر رابطك: <b>${referrals}</b> — مفتوح وسام <b>«نورٌ يمشي»</b>، جزاك الله خيراً!`;
    }
    if (referrals >= 5) {
        return `🌟 عدد من انضموا عبر رابطك: <b>${referrals}</b> — مفتوح وسام <b>«سفير الخير»</b> <i>(الهدف القادم: 20 لوسام «نورٌ يمشي» 👑)</i>`;
    }
    if (referrals >= 1) {
        return `🤝 عدد من انضموا عبر رابطك: <b>${referrals}</b> — مفتوح وسام <b>«دالّ على الخير»</b> <i>(الهدف القادم: 5 لوسام «سفير الخير» 🌟)</i>`;
    }
    return `🌱 عدد من انضموا عبر رابطك: <b>0</b> <i>(ادعُ أول صديق لفتح وسام «دالّ على الخير» 🤝)</i>`;
}

export async function sendShareMessage(ctx, client, Markup) {
    await saveChatFromCtx(ctx, client);

    const links = buildShareLinks(ctx);
    const record = links.isPrivate ? readChatRecord(links.userId) : null;
    const referrals = record?.referrals || 0;

    let message =
        `<b>🔃 مشاركة بوت مكتبتي | Maktbti 🌿</b>\n\n` +
        `قال النبي ﷺ: «مَنْ دَلَّ عَلَى خَيْرٍ فَلَهُ مِثْلُ أَجْرِ فَاعِلِهِ» (رواه مسلم).\n\n` +
        `انشر البوت بين أهلك وأصدقائك على تيليجرام وواتساب وفيسبوك ليكون صدقة جارية لك في كل آية وذكر وحديث يُقرأ بسببه 🤍\n\n` +
        `🔗 <b>رابط البوت الخاص بك:</b>\n${links.shareUrl}\n`;

    if (links.isPrivate) {
        message += `\n${getReferralStatusLine(referrals)}`;
    }

    const addLinks = buildAddToChatLinks(ctx);
    const keyboard = Markup.inlineKeyboard([
        ...buildSocialShareRows(Markup, links),
        [
            Markup.button.url('➕ أضف لمجموعتك 👥', addLinks.addGroupUrl),
            Markup.button.url('➕ أضف لقناتك 📢', addLinks.addChannelUrl),
        ],
        [
            Markup.button.switchToChat('⚡ مشاركة آية أو حديث في محادثة', ''),
            Markup.button.callback('💝 إهداء ذكر / صدقة جارية', 'sadaqah_card'),
        ],
        [
            Markup.button.callback('🏅 أوسمتي وإنجازاتي', 'my_achievements'),
            Markup.button.callback('عن البوت ℹ️', 'info'),
        ],
        [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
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

    client.action('add_to_chat', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const { addGroupUrl, addChannelUrl } = buildAddToChatLinks(ctx);
        const message =
            `<b>➕ أضف بوت مكتبتي إلى قناتك أو مجموعتك بضغطة واحدة 🌿</b>\n\n` +
            `اجعل قناتك أو مجموعتك صدقة جارية تنشر الخير تلقائياً كل يوم:\n` +
            `• ☀️ أذكار الصباح والمساء وآيات قرآنية بالتفسير الميسّر\n` +
            `• 📜 أحاديث صحيحة، قصص وعبر، وتقويم هجري يومي\n` +
            `• ⁉️ مسابقات دينية تفاعلية وتذكير بسنن الجمعة والصيام\n` +
            `• ⚙️ يمكنك تخصيص أو إيقاف النشر في أي وقت بإرسال كلمة <code>تعطيل</code>\n\n` +
            `اختر من الأسفل لإضافة البوت مباشرة بصلاحيات النشر الجاهزة ⬇️:`;

        const keyboard = Markup.inlineKeyboard([
            [Markup.button.url('📢 أضف البوت لقناتك (بصلاحية النشر)', addChannelUrl)],
            [Markup.button.url('👥 أضف البوت لمجموعتك', addGroupUrl)],
            [
                Markup.button.callback('مشاركة البوت 🔃', 'share'),
                Markup.button.callback('القائمة الرئيسية 🏠', 'start'),
            ],
        ]);

        await safeEditOrReply(ctx, message, keyboard, { disable_web_page_preview: true });
    });
}
