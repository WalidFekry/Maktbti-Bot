import fs from 'fs-extra';
import path from 'path';
import { saveChatFromCtx } from '../module/database_telegram.js';
import { readChatRecord, updateChatRecord, getEffectiveFooterName } from '../module/userPrefs.js';
import { checkCardRateLimit, generateAyahCard } from '../module/cardStudio.js';

const missions = fs.readJsonSync(path.join(path.resolve(), './files/json/daily_missions.json'));

function getTodayStr() {
    return new Date().toISOString().slice(0, 10);
}

function getDayOfYear() {
    const now = new Date();
    const start = new Date(now.getFullYear(), 0, 0);
    return Math.floor((now - start) / (1000 * 60 * 60 * 24));
}

export function computeUserBadges(record = {}) {
    const badges = [];
    const tasbeehTotal = record?.tasbeeh?.total || 0;
    const quizScore = record?.quizStats?.score || 0;
    const khatmas = record?.khatma?.completedKhatmas || 0;
    const missionCount = record?.missions?.completedCount || 0;
    const referrals = record?.referrals || 0;

    if (tasbeehTotal >= 100) badges.push('📿 ذاكر الله (100+ تسبيحة)');
    if (tasbeehTotal >= 1000) badges.push('🌟 مسبّح دائم (1000+ تسبيحة)');
    if (quizScore >= 50) badges.push('🧠 طالب علم (50+ نقطة)');
    if (quizScore >= 200) badges.push('🏆 متسابق ذهبي (200+ نقطة)');
    if (khatmas >= 1) badges.push(`📖 حافظ الختمة (${khatmas} ختمة)`);
    if (missionCount >= 3) badges.push('🎯 مبادر بالخير (3+ مهام)');
    if (referrals >= 1) badges.push(`🤝 دالّ على الخير (${referrals} دعوة)`);

    return badges;
}

export default async function dailyMissionButton(client, Markup) {
    function renderMissionView(record, mission, MarkupArg) {
        const mStats = record?.missions || { completedCount: 0, streak: 0, lastCompletedDate: null };
        const doneToday = mStats.lastCompletedDate === getTodayStr();
        const badges = computeUserBadges(record);

        let message =
            `<b>🎯 المهمة الإيمانية اليومية</b>\n\n` +
            `📌 <b>مهمة اليوم:</b> ${mission.task}\n` +
            `💡 <b>فضلها:</b> ${mission.why}\n\n` +
            `✅ المهام المنجزة: <b>${mStats.completedCount}</b> | 🔥 أيام الالتزام: <b>${mStats.streak}</b>\n`;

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
                MarkupArg.button.callback('🎨 بطاقة إنجازي', 'weekly_achievement_card'),
            ],
            [MarkupArg.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
        ]);

        return { message, keyboard };
    }

    client.action('daily_mission', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const record = readChatRecord(ctx?.chat?.id) || {};
        const todayMission = missions[getDayOfYear() % missions.length];
        const { message, keyboard } = renderMissionView(record, todayMission, Markup);
        await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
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
            m.streak += 1;
            m.lastCompletedDate = today;
            data.missions = m;
        });

        await ctx
            .answerCbQuery(alreadyDone ? '✅ سجّلت إنجاز اليوم مسبقاً، بارك الله فيك!' : '🎉 أحسنت! تم تسجيل إنجاز مهمة اليوم')
            .catch(() => {});

        const todayMission = missions[getDayOfYear() % missions.length];
        const { message, keyboard } = renderMissionView(updated || {}, todayMission, Markup);
        await ctx.editMessageText(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup }).catch(() => {});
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
            `🎯 المهام الإيمانية المنجزة: <b>${record?.missions?.completedCount || 0}</b>\n` +
            `🤝 الدعوات الناجحة: <b>${record?.referrals || 0}</b>\n\n`;

        if (badges.length) {
            message += `<b>الأوسمة المفتوحة (${badges.length}):</b>\n${badges.map((b) => `• ${b}`).join('\n')}`;
        } else {
            message += `<i>ابدأ بالتسبيح أو المسابقات أو المهام اليومية لفتح أوسمتك الأولى 🌿</i>`;
        }

        const keyboard = Markup.inlineKeyboard([
            [Markup.button.callback('🎨 تصميم بطاقة إنجازي', 'weekly_achievement_card')],
            [Markup.button.callback('🎯 المهمة الإيمانية اليومية', 'daily_mission')],
            [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
        ]);

        await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
    });

    client.action('weekly_achievement_card', async (ctx) => {
        if (!checkCardRateLimit(ctx?.from?.id)) {
            return ctx.answerCbQuery('⏳ وصلت للحد الأقصى (5 بطاقات في الساعة)، حاول لاحقاً.', { show_alert: true }).catch(() => {});
        }
        await ctx.answerCbQuery('🎨 جاري تصميم بطاقة إنجازك...').catch(() => {});

        const record = readChatRecord(ctx?.chat?.id) || {};
        const footerName = getEffectiveFooterName(ctx);
        const mainText =
            `تسبيحاتي: ${record?.tasbeeh?.total || 0}\n` +
            `نقاط المسابقات: ${record?.quizStats?.score || 0}\n` +
            `المهام المنجزة: ${record?.missions?.completedCount || 0} | الختمات: ${record?.khatma?.completedKhatmas || 0}`;

        const result = await generateAyahCard({
            title: 'إنجازي في بوت مكتبتي',
            mainText,
            footerName,
            themeKey: 'emerald',
        });

        if (result?.success && result?.buffer) {
            await ctx.replyWithPhoto(
                { source: result.buffer, filename: 'my_achievement.jpeg' },
                { caption: '🏅 بطاقة إنجازي في بوت مكتبتي • شاركها لتشجيع غيرك على الخير 🌿\n@maktbti_bot' }
            );
        } else {
            await ctx.reply('⚠️ تعذر إنشاء البطاقة حالياً.');
        }
    });
}
