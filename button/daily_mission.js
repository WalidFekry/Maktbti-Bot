import fs from 'fs-extra';
import path from 'path';
import { saveChatFromCtx } from '../module/database_telegram.js';
import { readChatRecord, updateChatRecord, getEffectiveFooterName } from '../module/userPrefs.js';
import { checkCardRateLimit, generateAyahCard } from '../module/cardStudio.js';
import { getTodayStr, computeNextStreak, safeEditOrReply } from '../module/uiHelpers.js';
import { buildShareLinks, buildSocialShareRows } from './share.js';

const missions = fs.readJsonSync(path.join(path.resolve(), './files/json/daily_missions.json'));

function getDayOfYear() {
    const now = new Date();
    const start = new Date(now.getFullYear(), 0, 0);
    return Math.floor((now - start) / (1000 * 60 * 60 * 24));
}

export function getTodayMission() {
    return missions[getDayOfYear() % missions.length];
}

export function computeUserBadges(record = {}) {
    const badges = [];
    const tasbeehTotal = record?.tasbeeh?.total || 0;
    const quizScore = record?.quizStats?.score || 0;
    const khatmas = record?.khatma?.completedKhatmas || 0;
    const missionCount = record?.missions?.completedCount || 0;
    const fastingCount = record?.fasting?.count || 0;
    const memorized = record?.memorize?.memorizedCount || 0;
    const referrals = record?.referrals || 0;

    if (tasbeehTotal >= 100) badges.push('📿 ذاكر الله (100+ تسبيحة)');
    if (tasbeehTotal >= 1000) badges.push('🌟 مسبّح دائم (1000+ تسبيحة)');
    if (quizScore >= 50) badges.push('🧠 طالب علم (50+ نقطة)');
    if (quizScore >= 200) badges.push('🏆 متسابق ذهبي (200+ نقطة)');
    if (khatmas >= 1) badges.push(`📖 حافظ الختمة (${khatmas} ختمة)`);
    if (missionCount >= 3) badges.push('🎯 مبادر بالخير (3+ مهام)');
    if (fastingCount >= 3) badges.push(`🌙 صائم متطوع (${fastingCount} أيام)`);
    if (memorized >= 3) badges.push(`🧠 حافظ للقرآن (${memorized} مقاطع)`);
    if (referrals >= 1) badges.push(`🤝 دالّ على الخير (${referrals} دعوة)`);
    if (referrals >= 5) badges.push(`🌟 سفير الخير (${referrals} دعوات)`);
    if (referrals >= 20) badges.push(`👑 نورٌ يمشي (${referrals} دعوة)`);

    return badges;
}

export function buildWeeklyDigestMessage(record = {}) {
    const badges = computeUserBadges(record);
    const tasbeehTotal = record?.tasbeeh?.total || 0;
    const quizScore = record?.quizStats?.score || 0;
    const khatmaStep = record?.khatma?.currentStep || 0;
    const khatmaTotal = record?.khatma?.totalSteps || 30;
    const missionCount = record?.missions?.completedCount || 0;
    const worshipFullDays = record?.worshipLog?.fullDays || 0;
    const worshipStreak = record?.worshipLog?.streak || 0;
    const fastingCount = record?.fasting?.count || 0;
    const memorized = record?.memorize?.memorizedCount || 0;
    const seerahDone = record?.seerahJourney?.completed || 0;

    let msg =
        `<b>📊 حصاد الأسبوع الإيماني — ملخص إنجازاتك في بوت مكتبتي</b>\n\n` +
        `📿 إجمالي التسبيحات: <b>${tasbeehTotal}</b>\n` +
        `✅ أيام دفتر العبادات المكتملة: <b>${worshipFullDays}</b> (🔥 التزام: ${worshipStreak})\n` +
        `📖 تقدم الختمة الحالية: <b>${khatmaStep}/${khatmaTotal}</b>\n` +
        `🌙 أيام الصيام التطوعي المسجّلة: <b>${fastingCount}</b>\n` +
        `🧠 مقاطع القرآن المحفوظة: <b>${memorized}</b>\n` +
        `🕌 محطات السيرة المكتملة: <b>${seerahDone}/30</b>\n` +
        `🎯 المهام الإيمانية المنجزة: <b>${missionCount}</b>\n` +
        `🏆 نقاط المسابقات الدينية: <b>${quizScore}</b>\n`;

    if (badges.length) {
        msg += `\n🏅 <b>أوسمتك المفتوحة (${badges.length}):</b>\n${badges.slice(0, 6).map((b) => `• ${b}`).join('\n')}\n`;
    }
    msg += `\n💡 <i>«أحبُّ الأعمال إلى الله أدومها وإن قلّ» — استمر في خطواتك المباركة 🌿</i>`;
    return msg;
}

export default async function dailyMissionButton(client, Markup) {
    function renderMissionView(record, mission, MarkupArg) {
        const mStats = record?.missions || { completedCount: 0, streak: 0, lastCompletedDate: null };
        const doneToday = mStats.lastCompletedDate === getTodayStr();
        const badges = computeUserBadges(record);

        let message =
            `<b>🎯 المهمة الإيمانية اليومية (${mission.id}/${missions.length}${mission.cat ? ` • ${mission.cat}` : ''})</b>\n\n` +
            `📌 <b>مهمة اليوم:</b> ${mission.task}\n` +
            `💡 <b>فضلها:</b> ${mission.why}\n\n` +
            `✅ المهام المنجزة: <b>${mStats.completedCount}</b> | 🔥 أيام الالتزام المتتالية: <b>${mStats.streak}</b>\n`;

        if (badges.length) {
            message += `\n🏅 <b>أوسمتك الحالية:</b>\n${badges.map((b) => `• ${b}`).join('\n')}`;
        }

        const keyboard = MarkupArg.inlineKeyboard([
            [
                MarkupArg.button.callback(
                    doneToday ? '✅ أتممت مهمة اليوم (أحسنت!)' : '✅ أتممت المهمة اليوم',
                    'mission_complete'
                ),
            ],
            [
                MarkupArg.button.callback('🏅 أوسمتي وإنجازاتي', 'my_achievements'),
                MarkupArg.button.callback('📊 حصاد الأسبوع', 'weekly_digest'),
            ],
            [
                MarkupArg.button.callback('🎨 بطاقة إنجازي', 'weekly_achievement_card'),
                MarkupArg.button.callback('📤 شارك البوت (أجر مضاعف)', 'share'),
            ],
            [MarkupArg.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
        ]);

        return { message, keyboard };
    }

    client.action('daily_mission', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const record = readChatRecord(ctx?.chat?.id) || {};
        const todayMission = getTodayMission();
        const { message, keyboard } = renderMissionView(record, todayMission, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action('mission_complete', async (ctx) => {
        await saveChatFromCtx(ctx, client);
        const today = getTodayStr();
        let alreadyDone = false;

        const updated = updateChatRecord(ctx?.chat?.id, (data) => {
            const m = data.missions || { completedCount: 0, streak: 0, lastCompletedDate: null };
            if (m.lastCompletedDate === today) {
                alreadyDone = true;
                return;
            }
            m.completedCount += 1;
            m.streak = computeNextStreak(m.lastCompletedDate, m.streak, today);
            m.lastCompletedDate = today;
            data.missions = m;
        });

        await ctx
            .answerCbQuery(alreadyDone ? '✅ سجّلت إنجاز اليوم مسبقاً، بارك الله فيك!' : '🎉 أحسنت! تم تسجيل إنجاز مهمة اليوم')
            .catch(() => {});

        const todayMission = getTodayMission();
        const { message, keyboard } = renderMissionView(updated || {}, todayMission, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action('weekly_digest', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const record = readChatRecord(ctx?.chat?.id) || {};
        const message = buildWeeklyDigestMessage(record);
        const keyboard = Markup.inlineKeyboard([
            [
                Markup.button.callback('🎨 تصميم بطاقة إنجازي', 'weekly_achievement_card'),
                Markup.button.callback('✅ دفتر العبادات', 'worship_checklist'),
            ],
            [Markup.button.callback('📤 شارك البوت وشجّع غيرك على الخير', 'share')],
            [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
        ]);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action('my_achievements', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const record = readChatRecord(ctx?.chat?.id) || {};
        const badges = computeUserBadges(record);

        let message =
            `<b>🏅 أوسمتي وإنجازاتي في بوت مكتبتي</b>\n\n` +
            `📿 إجمالي التسبيحات: <b>${record?.tasbeeh?.total || 0}</b>\n` +
            `🏆 نقاط المسابقات: <b>${record?.quizStats?.score || 0}</b>\n` +
            `📖 الختمات المكتملة: <b>${record?.khatma?.completedKhatmas || 0}</b>\n` +
            `🌙 أيام الصيام التطوعي: <b>${record?.fasting?.count || 0}</b>\n` +
            `🎯 المهام الإيمانية المنجزة: <b>${record?.missions?.completedCount || 0}</b>\n` +
            `🤝 الدعوات الناجحة: <b>${record?.referrals || 0}</b>\n\n`;

        if (badges.length) {
            message += `<b>الأوسمة المفتوحة (${badges.length}):</b>\n${badges.map((b) => `• ${b}`).join('\n')}`;
        } else {
            message += `<i>ابدأ بالتسبيح أو المسابقات أو المهام اليومية لفتح أوسمتك الأولى 🌿</i>`;
        }

        const keyboard = Markup.inlineKeyboard([
            [
                Markup.button.callback('📊 بطاقة حصادك الشهري', 'monthly_wrapped'),
                Markup.button.callback('🎨 بطاقة إنجازي', 'weekly_achievement_card'),
            ],
            [
                Markup.button.callback('📅 حصاد الأسبوع', 'weekly_digest'),
                Markup.button.callback('🎯 المهمة اليومية', 'daily_mission'),
            ],
            [Markup.button.callback('📤 ادعُ أصدقاءك (وسام)', 'share')],
            [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
        ]);

        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action('weekly_achievement_card', async (ctx) => {
        if (!checkCardRateLimit(ctx?.from?.id)) {
            return ctx.answerCbQuery('⏳ وصلت للحد الأقصى (5 بطاقات في الساعة)، حاول لاحقاً.', { show_alert: true }).catch(() => {});
        }
        await ctx.answerCbQuery('🎨 جاري تصميم بطاقة إنجازك...').catch(() => {});

        const record = readChatRecord(ctx?.chat?.id) || {};
        const footerName = getEffectiveFooterName(ctx);
        const mainText =
            `تسبيحاتي: ${record?.tasbeeh?.total || 0} | صيامي: ${record?.fasting?.count || 0} يوم\n` +
            `نقاط المسابقات: ${record?.quizStats?.score || 0} | المهام: ${record?.missions?.completedCount || 0}\n` +
            `الختمات: ${record?.khatma?.completedKhatmas || 0} | مقاطع الحفظ: ${record?.memorize?.memorizedCount || 0}`;

        const result = await generateAyahCard({
            title: 'حصاد إنجازي في بوت مكتبتي',
            mainText,
            footerName,
            themeKey: 'emerald',
        });

        if (result?.success && result?.buffer) {
            const shareLinks = buildShareLinks(
                ctx,
                `🏅 شاركت حصاد إنجازي في بوت مكتبتي! جرّبه الآن واجعله رفيقك الإيماني اليومي 🌿`
            );
            const cardKeyboard = Markup.inlineKeyboard([
                ...buildSocialShareRows(Markup, shareLinks),
                [Markup.button.callback('🏅 أوسمتي وإنجازاتي', 'my_achievements')],
            ]);
            await ctx.replyWithPhoto(
                { source: result.buffer, filename: 'my_achievement.jpeg' },
                {
                    caption: '🏅 بطاقة إنجازي في بوت مكتبتي • شارك البوت لتشجيع غيرك على الخير ولك مثل أجره 🌿\n@maktbti_bot',
                    reply_markup: cardKeyboard.reply_markup,
                }
            );
        } else {
            await ctx.reply('⚠️ تعذر إنشاء البطاقة حالياً.');
        }
    });
}
