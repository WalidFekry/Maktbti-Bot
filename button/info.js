import { saveChatFromCtx } from '../module/database_telegram.js';

export async function sendInfoMessage(ctx, client, Markup) {
    await saveChatFromCtx(ctx, client);

    const botUser = ctx?.botInfo?.username || 'maktbti_bot';

    const message =
        `<b>ℹ️ عن بوت مكتبتي | Maktbti 🌿</b>\n\n` +
        `رفيق المسلم اليومي على تيليجرام — يجمع أهم العبادات والمصادر الشرعية الموثقة في مكان واحد بواجهة سريعة ومريحة:\n\n` +
        `• <b>📖 القرآن الكريم:</b> 158 قارئاً، قارئ القرآن بالبحث والتفسير والفاصل الذكي، مُحفّظ القرآن بالإخفاء، وختمات فردية وجماعية للعائلة.\n` +
        `• <b>🕌 عباداتي اليوم:</b> دفتر العبادات التفاعلي، السنن الرواتب الـ 12، رفيق الصيام التطوعي الذكي، ومواقيت الصلاة والضحى وقيام الليل لـ 66 مدينة.\n` +
        `• <b>📜 المكتبة والتعلّم:</b> 1,000 حديث صحيح، 300 قصة موثقة، غريب القرآن، رحلة السيرة (30 محطة)، الفقه الميسّر، من أخلاق الإسلام، أسماء الله الحسنى، وفتاوى الشيخ ابن باز.\n` +
        `• <b>📿 الأذكار والتفاعل:</b> حصن المسلم، أذكار الصباح والمساء بالعدّاد، المسبحة بأهداف يومية، أدعية لحالتك، استوديو البطاقات، مسابقات، مهام يومية، وإشعارات ذكية مع ساعات الهدوء (<code>/settings</code>).\n` +
        `• <b>⚡ الوضع السريع:</b> اكتب <code>@${botUser}</code> في أي محادثة لمشاركة آية أو حديث أو ذكر فوراً.\n\n` +
        `📩 للمساهمة في التطوير أو الإبلاغ عن مشكلة أو اقتراح ميزة جديدة:\n` +
        `راسل المطوّر عبر <b><a href="https://t.me/walid_fekry">الخاص 📥</a></b>`;

    const keyboard = Markup.inlineKeyboard([
        [
            Markup.button.url('جروب البوت 🌿', 'https://t.me/appmaktbti'),
            Markup.button.url('قناة البوت 🌿', 'https://t.me/app_maktbti'),
        ],
        [
            Markup.button.callback('مشاركة البوت 🔃', 'share'),
            Markup.button.callback('إعدادات الإشعارات ⚙️', 'notification_settings'),
        ],
        [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
    ]);

    await ctx.reply(message, {
        parse_mode: 'HTML',
        reply_markup: keyboard.reply_markup,
        disable_web_page_preview: true,
    });
}

export default async function infoButton(client, Markup) {
    client.action('info', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await sendInfoMessage(ctx, client, Markup);
    });
}
