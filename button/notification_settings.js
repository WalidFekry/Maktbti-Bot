import fs from 'fs-extra';
import path from 'path';
import { saveChatFromCtx } from '../module/database_telegram.js';

const __dirname = path.resolve();

export const NOTIFICATION_TOPICS = [
    { key: 'hijri', label: 'التقويم الهجري 📅' },
    { key: 'quran', label: 'تلاوة القرآن اليومية 🎧' },
    { key: 'video', label: 'فيديوهات القرآن 🎥' },
    { key: 'photo', label: 'الصور الإسلامية 🖼️' },
    { key: 'tafseer', label: 'آية وتفسير 🌾' },
    { key: 'quote', label: 'الاقتباس اليومي 💬' },
    { key: 'friday', label: 'سنن الجمعة وسورة الكهف 🕌' },
];

export function isSubscribed(user, topicKey) {
    if (user?.evenPost === false) return false;
    if (!user?.subscriptions) return true;
    return user.subscriptions[topicKey] !== false;
}

function getChatDbPath(chatId) {
    if (chatId === undefined || chatId === null || !/^-?\d+$/.test(String(chatId))) return null;
    return path.join(__dirname, `./database/${chatId}.json`);
}

function renderSettingsKeyboard(user, Markup) {
    const rows = NOTIFICATION_TOPICS.map((t) => {
        const enabled = isSubscribed(user, t.key);
        return [Markup.button.callback(`${enabled ? '✅' : '❌'} ${t.label}`, `notif_toggle_${t.key}`)];
    });
    rows.push([
        Markup.button.callback('✅ تفعيل الكل', 'notif_all_on'),
        Markup.button.callback('🚫 إيقاف الكل', 'notif_all_off'),
    ]);
    rows.push([Markup.button.callback('📢 تخصيص توقيع القناة على البطاقات', 'channel_branding')]);
    rows.push([Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')]);
    return Markup.inlineKeyboard(rows);
}

async function canModifyChatSettings(ctx) {
    const type = ctx?.chat?.type;
    if (type === 'private') return true;
    if (type === 'group' || type === 'supergroup') {
        const admins = await ctx.getChatAdministrators().catch(() => []);
        return admins.some((a) => a?.user?.id === ctx?.from?.id);
    }
    return false;
}

export default async function notificationSettings(client, Markup) {
    async function showSettings(ctx, edit = false) {
        await saveChatFromCtx(ctx, client);
        const dbPath = getChatDbPath(ctx?.chat?.id);
        const user = dbPath && fs.existsSync(dbPath) ? fs.readJsonSync(dbPath) : {};

        const message =
            '<b>⚙️ إعدادات الإشعارات والرسائل المجدولة</b>\n\n' +
            'تحكّم في أنواع الرسائل التلقائية التي ترغب باستلامها بالضغط على كل خيار:';
        const keyboard = renderSettingsKeyboard(user, Markup);

        if (edit) {
            await ctx.editMessageText(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup }).catch(() => {});
        } else {
            await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
        }
    }

    client.action('notification_settings', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await showSettings(ctx, false);
    });

    client.command('settings', async (ctx) => {
        await showSettings(ctx, false);
    });

    client.action(/^notif_toggle_([a-z]+)$/, async (ctx) => {
        const key = ctx.match[1];
        if (!NOTIFICATION_TOPICS.some((t) => t.key === key)) return;

        if (!(await canModifyChatSettings(ctx))) {
            return ctx.answerCbQuery('⚠️ يجب أن تكون مشرفاً لتعديل إعدادات المجموعة', { show_alert: true }).catch(() => {});
        }

        const dbPath = getChatDbPath(ctx?.chat?.id);
        if (!dbPath || !fs.existsSync(dbPath)) return;

        const user = fs.readJsonSync(dbPath);
        user.subscriptions = user.subscriptions || {};
        const currentlyOn = isSubscribed(user, key);
        user.subscriptions[key] = !currentlyOn;
        if (!currentlyOn) user.evenPost = true;
        fs.writeJsonSync(dbPath, user, { spaces: '\t' });

        await ctx.answerCbQuery(!currentlyOn ? '✅ تم التفعيل' : '❌ تم الإيقاف').catch(() => {});
        await showSettings(ctx, true);
    });

    client.action(/^notif_all_(on|off)$/, async (ctx) => {
        const enable = ctx.match[1] === 'on';
        if (!(await canModifyChatSettings(ctx))) {
            return ctx.answerCbQuery('⚠️ يجب أن تكون مشرفاً لتعديل إعدادات المجموعة', { show_alert: true }).catch(() => {});
        }

        const dbPath = getChatDbPath(ctx?.chat?.id);
        if (!dbPath || !fs.existsSync(dbPath)) return;

        const user = fs.readJsonSync(dbPath);
        user.evenPost = enable;
        user.subscriptions = {};
        for (const t of NOTIFICATION_TOPICS) {
            user.subscriptions[t.key] = enable;
        }
        fs.writeJsonSync(dbPath, user, { spaces: '\t' });

        await ctx.answerCbQuery(enable ? '✅ تم تفعيل جميع الإشعارات' : '🚫 تم إيقاف جميع الإشعارات').catch(() => {});
        await showSettings(ctx, true);
    });
}
