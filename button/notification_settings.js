import { saveChatFromCtx, onChatPurged } from '../module/database_telegram.js';
import { readChatRecord, updateChatRecord } from '../module/userPrefs.js';
import { getCityByKey } from './prayer_times.js';
import { getTodayStr, safeEditOrReply } from '../module/uiHelpers.js';

export const NOTIFICATION_TOPICS = [
    { key: 'adhkar', label: 'أذكار الصباح والمساء ☀️' },
    { key: 'fasting', label: 'تذكير الصيام التطوعي 🌙' },
    { key: 'hadith', label: 'حديث نبوي يومي 📜' },
    { key: 'story', label: 'قصة وعبرة يومية 📚' },
    { key: 'daily_series', label: 'غريب القرآن وسنة يومية 🌱' },
    { key: 'daily_quiz', label: 'سؤال ديني يومي ⁉️' },
    { key: 'hijri', label: 'التقويم الهجري 📅' },
    { key: 'quran', label: 'تلاوة القرآن اليومية 🎧' },
    { key: 'video', label: 'فيديوهات القرآن 🎥' },
    { key: 'photo', label: 'الصور الإسلامية 🖼️' },
    { key: 'tafseer', label: 'آية وتفسير 🌾' },
    { key: 'quote', label: 'الاقتباس اليومي 💬' },
    { key: 'friday', label: 'الجمعة وليلتها وساعة الاستجابة 🕌' },
    { key: 'seasonal', label: 'المناسبات والمواسم الإسلامية 🌙' },
    { key: 'khatma_reminder', label: 'تذكير ورد ختمة القرآن 🎯' },
    { key: 'weekly_digest', label: 'حصاد الأسبوع الإيماني 📊' },
    { key: 'sunnah_times', label: 'تذكير الضحى والوتر (مدينتك) ⏰', defaultOff: true },
    { key: 'qiyam', label: 'تذكير قيام ثلث الليل 🌌', defaultOff: true },
];

const OPT_IN_TOPICS = new Set(NOTIFICATION_TOPICS.filter((t) => t.defaultOff).map((t) => t.key));

export const FREQUENCY_PRESETS = {
    light: { label: '🟢 خفيف', topics: ['adhkar', 'fasting', 'quote', 'friday', 'seasonal'] },
    medium: {
        label: '🟡 متوسط',
        topics: ['adhkar', 'fasting', 'hadith', 'daily_series', 'hijri', 'tafseer', 'quote', 'friday', 'seasonal', 'khatma_reminder', 'weekly_digest'],
    },
    full: { label: '🔵 كامل', topics: NOTIFICATION_TOPICS.filter((t) => !t.defaultOff).map((t) => t.key) },
};

// Bounded daily delivery tracker to honor user.maxDailyNotifs without excessive disk writes
const dailyDeliveryCounts = new Map();
let lastDeliveryCountDate = getTodayStr();

onChatPurged((idStr) => {
    dailyDeliveryCounts.delete(idStr);
    dailyDeliveryCounts.delete(Number(idStr));
});

function getUserLocalHour(user, now = new Date()) {
    const city = user?.prayerCity ? getCityByKey(user.prayerCity) : null;
    if (city?.tz) {
        try {
            const hr = Number(
                new Intl.DateTimeFormat('en-US', { hour: '2-digit', hour12: false, timeZone: city.tz }).format(now)
            );
            if (!Number.isNaN(hr)) return hr % 24;
        } catch {
            // fallback to server hour
        }
    }
    return now.getHours();
}

export function isInQuietHours(user, now = new Date()) {
    if (!user?.quietHours) return false;
    const hr = getUserLocalHour(user, now);
    // Quiet window: 23:00 -> 06:00 local time
    return hr >= 23 || hr < 6;
}

export function isSubscribed(user, topicKey) {
    if (user?.evenPost === false) return false;
    if (user?.permissions?.canSendMessages === false) return false;
    if (user?.subscriptions && typeof user.subscriptions[topicKey] === 'boolean') {
        return user.subscriptions[topicKey];
    }
    if (OPT_IN_TOPICS.has(topicKey)) return false;
    if (user?.frequency && FREQUENCY_PRESETS[user.frequency]) {
        return FREQUENCY_PRESETS[user.frequency].topics.includes(topicKey);
    }
    return true;
}

export function shouldDeliverNotification(user, topicKey, { now = new Date(), bypassQuiet = false } = {}) {
    if (!isSubscribed(user, topicKey)) return false;
    if (!bypassQuiet && isInQuietHours(user, now)) return false;

    const cap = Number(user?.maxDailyNotifs || 0);
    if (cap > 0) {
        const today = getTodayStr(now);
        if (today !== lastDeliveryCountDate) {
            dailyDeliveryCounts.clear();
            lastDeliveryCountDate = today;
        }
        const key = String(user.id);
        const used = dailyDeliveryCounts.get(key) || 0;
        if (used >= cap) return false;
        if (dailyDeliveryCounts.size > 50000) dailyDeliveryCounts.clear();
        dailyDeliveryCounts.set(key, used + 1);
    }
    return true;
}

function renderSettingsKeyboard(user, Markup) {
    const currentFreq = user?.frequency || 'full';
    const quietOn = Boolean(user?.quietHours);
    const maxDaily = user?.maxDailyNotifs || 0;
    const maxLabel = maxDaily ? `${maxDaily}/يوم` : 'بدون حد';
    const offsetVal = Number.isInteger(user?.hijriOffset) ? user.hijriOffset : 0;
    const offsetLabel = offsetVal > 0 ? `+${offsetVal}` : `${offsetVal}`;

    const rows = [
        [
            Markup.button.callback(`${currentFreq === 'light' ? '✔️ ' : ''}🟢 خفيف`, 'notif_freq_light'),
            Markup.button.callback(`${currentFreq === 'medium' ? '✔️ ' : ''}🟡 متوسط`, 'notif_freq_medium'),
            Markup.button.callback(`${currentFreq === 'full' ? '✔️ ' : ''}🔵 كامل`, 'notif_freq_full'),
        ],
        [
            Markup.button.callback(`${quietOn ? '🔕' : '🔔'} ساعات الهدوء (11م–6ص)`, 'notif_toggle_quiet'),
            Markup.button.callback(`🔢 الحد اليومي: ${maxLabel}`, 'notif_cycle_cap'),
        ],
        [Markup.button.callback(`🌙 إزاحة الهلال الهجري لبلدك: ${offsetLabel} يوم`, 'notif_cycle_hijri')],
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
        const user = readChatRecord(ctx?.chat?.id) || {};
        const city = user?.prayerCity ? getCityByKey(user.prayerCity) : null;

        const message =
            '<b>⚙️ إعدادات الإشعارات الذكية والتقويم</b>\n\n' +
            `🌍 مدينتك المحفوظة: <b>${city ? city.name : 'غير محددة (اخترها من مواقيت الصلاة لتنبيهات الضحى والقيام)'}</b>\n\n` +
            'تحكّم في مستوى التكرار، ساعات الهدوء، الحد الأقصى اليومي، إزاحة الهلال الهجري، وكل قسم بشكل منفصل:';
        const keyboard = renderSettingsKeyboard(user, Markup);

        if (edit) {
            await safeEditOrReply(ctx, message, keyboard);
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

    client.action('notif_toggle_quiet', async (ctx) => {
        if (!(await canModifyChatSettings(ctx))) {
            return ctx.answerCbQuery('⚠️ يجب أن تكون مشرفاً لتعديل إعدادات المجموعة', { show_alert: true }).catch(() => {});
        }
        let nextVal = false;
        updateChatRecord(ctx?.chat?.id, (user) => {
            user.quietHours = !user.quietHours;
            nextVal = user.quietHours;
        });
        await ctx.answerCbQuery(nextVal ? '🔕 تم تفعيل ساعات الهدوء (11 م – 6 ص)' : '🔔 تم إيقاف ساعات الهدوء').catch(() => {});
        await showSettings(ctx, true);
    });

    client.action('notif_cycle_cap', async (ctx) => {
        if (!(await canModifyChatSettings(ctx))) {
            return ctx.answerCbQuery('⚠️ يجب أن تكون مشرفاً لتعديل إعدادات المجموعة', { show_alert: true }).catch(() => {});
        }
        const caps = [0, 3, 6];
        let nextCap = 0;
        updateChatRecord(ctx?.chat?.id, (user) => {
            const cur = user.maxDailyNotifs || 0;
            nextCap = caps[(caps.indexOf(cur) + 1) % caps.length];
            user.maxDailyNotifs = nextCap;
        });
        await ctx.answerCbQuery(nextCap ? `🔢 الحد اليومي: ${nextCap} إشعارات/يوم` : '🔢 الحد اليومي: بدون حد').catch(() => {});
        await showSettings(ctx, true);
    });

    client.action('notif_cycle_hijri', async (ctx) => {
        if (!(await canModifyChatSettings(ctx))) {
            return ctx.answerCbQuery('⚠️ يجب أن تكون مشرفاً لتعديل إعدادات المجموعة', { show_alert: true }).catch(() => {});
        }
        const vals = [0, 1, -1];
        let nextOffset = 0;
        updateChatRecord(ctx?.chat?.id, (user) => {
            const cur = Number.isInteger(user.hijriOffset) ? user.hijriOffset : 0;
            nextOffset = vals[(vals.indexOf(cur) + 1) % vals.length];
            user.hijriOffset = nextOffset;
        });
        await ctx.answerCbQuery(`🌙 تم ضبط إزاحة الهلال الهجري إلى ${nextOffset > 0 ? `+${nextOffset}` : nextOffset} يوم`).catch(() => {});
        await showSettings(ctx, true);
    });

    client.action(/^notif_freq_(light|medium|full)$/, async (ctx) => {
        const freq = ctx.match[1];
        if (!(await canModifyChatSettings(ctx))) {
            return ctx.answerCbQuery('⚠️ يجب أن تكون مشرفاً لتعديل إعدادات المجموعة', { show_alert: true }).catch(() => {});
        }
        const allowed = FREQUENCY_PRESETS[freq].topics;
        updateChatRecord(ctx?.chat?.id, (user) => {
            user.evenPost = true;
            user.frequency = freq;
            user.subscriptions = user.subscriptions || {};
            for (const t of NOTIFICATION_TOPICS) {
                if (!t.defaultOff) {
                    user.subscriptions[t.key] = allowed.includes(t.key);
                }
            }
        });

        await ctx.answerCbQuery(`✅ تم تفعيل المستوى: ${FREQUENCY_PRESETS[freq].label}`).catch(() => {});
        await showSettings(ctx, true);
    });

    client.action(/^notif_toggle_([a-z_]+)$/, async (ctx) => {
        const key = ctx.match[1];
        if (!NOTIFICATION_TOPICS.some((t) => t.key === key)) return;
        if (!(await canModifyChatSettings(ctx))) {
            return ctx.answerCbQuery('⚠️ يجب أن تكون مشرفاً لتعديل إعدادات المجموعة', { show_alert: true }).catch(() => {});
        }

        let turnedOn = false;
        updateChatRecord(ctx?.chat?.id, (user) => {
            user.subscriptions = user.subscriptions || {};
            const currentlyOn = isSubscribed(user, key);
            user.subscriptions[key] = !currentlyOn;
            turnedOn = !currentlyOn;
            if (turnedOn) user.evenPost = true;
        });

        await ctx.answerCbQuery(turnedOn ? '✅ تم التفعيل' : '❌ تم الإيقاف').catch(() => {});
        await showSettings(ctx, true);
    });

    client.action(/^notif_all_(on|off)$/, async (ctx) => {
        const enable = ctx.match[1] === 'on';
        if (!(await canModifyChatSettings(ctx))) {
            return ctx.answerCbQuery('⚠️ يجب أن تكون مشرفاً لتعديل إعدادات المجموعة', { show_alert: true }).catch(() => {});
        }

        updateChatRecord(ctx?.chat?.id, (user) => {
            user.evenPost = enable;
            user.frequency = enable ? 'full' : 'light';
            user.subscriptions = {};
            for (const t of NOTIFICATION_TOPICS) {
                user.subscriptions[t.key] = enable && !t.defaultOff;
            }
        });

        await ctx.answerCbQuery(enable ? '✅ تم تفعيل الإشعارات الأساسية' : '🚫 تم إيقاف جميع الإشعارات').catch(() => {});
        await showSettings(ctx, true);
    });
}
