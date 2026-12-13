import { Scenes, Markup } from 'telegraf';
import { saveChatFromCtx } from '../module/database_telegram.js';
import escapeHtml from '../module/escapeHtml.js';
import createStartKeyboard from '../module/startMenu.js';

export default new Scenes.WizardScene(
    'start',
    async (ctx) => {
        const username_chat = ctx?.chat?.username;
        const name_chat = ctx?.chat?.first_name ?? ctx?.chat?.last_name ?? ctx?.chat?.title;
        const name_bot = ctx?.botInfo?.first_name;
        const message_id = ctx?.message?.message_id;

        await saveChatFromCtx(ctx);
        const button = createStartKeyboard(Markup);

        const safeDisplayName = escapeHtml(name_chat ? name_chat : `@${username_chat}`);
        const safeBotName = escapeHtml(name_bot);
        let message = ` اختر يا ${safeDisplayName} الخدمة التي تريدها من ${safeBotName} 👋 \n\n`;
        message += 'يقدم هذا البوت العديد من الخدمات التي يحتاجها المسلم في يومه 🌸\n\n';
        message += 'قم بالتنقل بين الخدمات بالضغط على الازرار التي بالأسفل 🔘 ⬇️';

        await ctx.reply(message, { parse_mode: 'HTML', reply_markup: button.reply_markup, reply_to_message_id: message_id });

        return ctx?.scene?.leave();
    }
);
