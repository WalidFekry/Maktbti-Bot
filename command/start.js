import { saveChatFromCtx } from '../module/database_telegram.js';
import get_database_telegram from '../module/get_database_telegram.js';
import escapeHtml from '../module/escapeHtml.js';
import createStartKeyboard from '../module/startMenu.js';
import { updateChatRecord } from '../module/userPrefs.js';
import { renderGroupKhatmaView, renderSadaqahPage } from '../button/community.js';

export default async function start(client, Markup) {
    client.start(async (ctx) => {
        const username_chat = ctx?.chat?.username;
        const name_chat = ctx?.chat?.first_name ?? ctx?.chat?.last_name ?? ctx?.chat?.title;
        const name_bot = ctx?.botInfo?.first_name;
        const message_id = ctx?.message?.message_id;
        const [getUserAll, getSupergroup, getChannel] = await Promise.all([
            get_database_telegram("all"),
            get_database_telegram("supergroup"),
            get_database_telegram("channel"),
        ]);
        const safeDisplayName = escapeHtml(name_chat ? name_chat : `@${username_chat}`);
        const safeBotName = escapeHtml(name_bot);
        let message = `مرحباً بك يا ${safeDisplayName} في  ${safeBotName} 👋 \n\n`
        message += 'يقدم هذا البوت العديد من الخدمات التي يحتاجها المسلم في يومه 🌸\n\n'
        message += 'إحصائيات البوت ⚡\n\n'
        message += `عدد المحادثات : ${getUserAll.length}\n`
        message += `عدد المجموعات : ${getSupergroup.length}\n`
        message += `عدد القنوات : ${getChannel.length}\n\n`
        message += 'صلاحيات البوت ⚠️\n\n'
        message += '- .المجموعات: اذا كانت المجموعة عامة ومسموح فيها بالكتابة لا يحتاج البوت الى صلاحيات اما اذا كانت المجموعة مقيدة يجب ان يمتلك البوت صلاحية الكتابة\n\n'
        message += '- .القنوات: يجب ان يكون البوت مشرف ويمتلك صلاحية الكتابة\n\n'
        message += 'لتفعيل النشر التلقائي ارسل كلمة "تفعيل" ✅\n'
        message += 'لإيقاف النشر التلقائي ارسل كلمة "تعطيل" 🚫\n \n'
        message += 'قم بالتنقل بين الخدمات بالضغط على الازرار التي بالأسفل 🔘 ⬇️'

        await saveChatFromCtx(ctx, client, { EditPermissions: true });

        const payload = ctx?.startPayload?.trim();
        if (payload?.startsWith('quiz_')) {
            const targetScore = Number(payload.replace('quiz_', '')) || 0;
            const challengeKeyboard = Markup.inlineKeyboard([
                [Markup.button.callback('⚔️ ابدأ التحدي الآن!', 'question')],
                [Markup.button.callback('🏆 لوحة المتصدرين', 'quiz_leaderboard')],
                [Markup.button.callback('القائمة الرئيسية 🏠', 'start')],
            ]);
            await ctx.reply(
                `⚔️ <b>تحدّي المسابقة الدينية!</b>\n\n` +
                `صديقك يتحداك في المسابقات الدينية برصيد <b>${targetScore}</b> نقطة!\n` +
                `اضغط بالأسفل لبدء التحدي ومحاولة التفوّق عليه 🔥`,
                { parse_mode: 'HTML', reply_markup: challengeKeyboard.reply_markup }
            );
            return;
        }

        if (payload?.startsWith('gk_')) {
            const code = payload.replace('gk_', '');
            const view = renderGroupKhatmaView(code, ctx?.botInfo?.username, Markup);
            if (view) {
                await ctx.reply(view.message, {
                    parse_mode: 'HTML',
                    disable_web_page_preview: true,
                    reply_markup: view.keyboard.reply_markup,
                });
                return;
            }
        }

        if (payload?.startsWith('sdq_')) {
            const id = payload.replace('sdq_', '');
            const view = renderSadaqahPage(id, Markup);
            if (view) {
                await ctx.reply(view.message, {
                    parse_mode: 'HTML',
                    reply_markup: view.keyboard.reply_markup,
                });
                return;
            }
        }

        if (payload?.startsWith('ref_')) {
            const refId = payload.replace('ref_', '');
            if (/^-?\d+$/.test(refId) && String(ctx?.from?.id) !== refId) {
                updateChatRecord(refId, (data) => {
                    data.referrals = (data.referrals || 0) + 1;
                });
            }
        }

        const button = createStartKeyboard(Markup);

        await ctx.reply(message, { parse_mode: 'HTML', reply_markup: button.reply_markup, reply_to_message_id: message_id });
    });
}