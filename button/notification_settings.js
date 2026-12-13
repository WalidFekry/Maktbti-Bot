import fs from 'fs-extra';
import path from 'path';
import { saveChatFromCtx } from '../module/database_telegram.js';

const __dirname = path.resolve();

export const NOTIFICATION_TOPICS = [
    { key: 'adhkar', label: 'أذكار الصباح والمساء ☀️' },
    { key: 'hadith', label: 'حديث يومي من الأربعين 📜' },
    { key: 'story', label: 'قصة وعبرة يومية 📚' },
    { key: 'hijri', label: 'التقويم الهجري 📅' },
    { key: 'quran', label: 'تلاوة القرآن اليومية 🎧' },
    { key: 'video', label: 'فيديوهات القرآن 🎥' },
    { key: 'photo', label: 'الصور الإسلامية 🖼️' },
    { key: 'tafseer', label: 'آية وتفسير 🌾' },
    { key: 'quote', label: 'الاقتباس اليومي 💬' },
    { key: 'friday', label: 'سنن الجمعة وساعة الاستجابة 🕌' },
    { key: 'seasonal', label: 'المناسبات والمواسم الإسلامية 🌙' },
    { key: 'khatma_reminder', label: 'تذكير ورد ختمة القرآن 🎯' },
];

export const FREQUENCY_PRESETS = {
    light: { label: '🟢 خفيف', topics: ['adhkar', 'quote', 'friday', 'seasonal'] },
    medium: { label: '🟡 متوسط', topics: ['adhkar', 'hadith', 'hijri', 'tafseer', 'quote', 'friday', 'seasonal', 'khatma_reminder'] },
    full: { label: '🔵 كامل', topics: NOTIFICATION_TOPICS.map((t) => t.key) },
};

export function isSubscribed(user, topicKey) {
    if (user?.evenPost === false) return false;
    if (user?.subscriptions && typeof user.subscriptions[topicKey] === 'boolean') {
        return user.subscriptions[topicKey];
    }
    if (user?.frequency && FREQUENCY_PRESETS[user.frequency]) {
        return FREQUENCY_PRESETS[user.frequency].topics.includes(topicKey);
    }
    return true;
}

function getChatDbPath(chatId) {
    if (chatId === undefined || chatId === null || !/^-?\d+$/.test(String(chatId))) return null;
    return path.join(__dirname, `./database/${chatId}.json`);
}

function renderSettingsKeyboard(user, Markup) {
    const currentFreq = user?.frequency || 'full';
    const rows = [
        [
            Markup.button.callback(`${currentFreq === 'light' ? '✔️ ' : ''}🟢 خفيف`, 'notif_freq_light'),
            Markup.button.callback(`${currentFreq === 'medium' ? '✔️ ' : ''}🟡 متوسط`, 'notif_freq_medium'),
            Markup.button.callback(`${currentFreq === 'full' ? '✔️ ' : ''}🔵 كامل`, 'notif_freq_full'),
        ],
    ];

    for (let i = 0; i < NOTIFICATION_TOPICS.length; i += 2) {
        const t1 = NOTIFICATION_TOPICS[i];
        const pair = [Markup.button.callback(`${isSubscribed(user, t1.key) ? '✅' : '❌'} ${t1.label}`, `notif_toggle_${t1.key}`)];
        if (NOTIFICATION_TOPICS[i + 1]) {
            const t2 = NOTIFICATION_TOPICS[i + 1];
            pair.push(Markup.button.callback(`${isSubscribed(user, t2.key) ? '✅' : '❌'} ${t2.label}`, `notif_toggle_${t2.key}`));
        }
        rows.push(pair);
    }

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
            'اختر مستوى التكرار السريع (<b>خفيف / متوسط / كامل</b>) أو تحكّم في كل قسم بشكل منفصل:';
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

    client.action(/^notif_freq_(light|medium|full)$/, async (ctx) => {
        const freq = ctx.match[1];
        if (!(await canModifyChatSettings(ctx))) {
            return ctx.answerCbQuery('⚠️ يجب أن تكون مشرفاً لتعديل إعدادات المجموعة', { show_alert: true }).catch(() => {});
        }
        const dbPath = getChatDbPath(ctx?.chat?.id);
        if (!dbPath || !fs.existsSync(dbPath)) return;

        const user = fs.readJsonSync(dbPath);
        user.evenPost = true;
        user.frequency = freq;
        user.subscriptions = {};
        const allowed = FREQUENCY_PRESETS[freq].topics;
        for (const t of NOTIFICATION_TOPICS) {
            user.subscriptions[t.key] = allowed.includes(t.key);
        }
        fs.writeJsonSync(dbPath, user, { spaces: '\t' });

        await ctx.answerCbQuery(`✅ تم تفعيل المستوى: ${FREQUENCY_PRESETS[freq].label}`).catch(() => {});
        await showSettings(ctx, true);
    });

    client.action(/^notif_toggle_([a-z_]+)$/, async (ctx) => {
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
        user.frequency = enable ? 'full' : 'light';
        user.subscriptions = {};
        for (const t of NOTIFICATION_TOPICS) {
            user.subscriptions[t.key] = enable;
        }
        fs.writeJsonSync(dbPath, user, { spaces: '\t' });

        await ctx.answerCbQuery(enable ? '✅ تم تفعيل جميع الإشعارات' : '🚫 تم إيقاف جميع الإشعارات').catch(() => {});
        await showSettings(ctx, true);
    });
}
