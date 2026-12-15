import fs from 'fs-extra';
import path from 'path';
import { saveChatFromCtx } from '../module/database_telegram.js';
import { readChatRecord, updateChatRecord } from '../module/userPrefs.js';
import { getTodayStr, computeNextStreak, buildProgressBar } from '../module/uiHelpers.js';
import { buildShareLinks, buildSocialShareRows } from './share.js';

const tafseer = fs.readJsonSync(path.join(path.resolve(), './files/json/tafseerMouaser.json'));

// Build start surah/ayah for each of the 30 Juz from local tafseerMouaser.json
const JUZ_STARTS = {};
for (const item of tafseer) {
    const j = Number(item.jozz);
    if (j >= 1 && j <= 30 && !JUZ_STARTS[j]) {
        JUZ_STARTS[j] = {
            sura: Number(item.sura_no),
            aya: Number(item.aya_no),
            suraName: item.sura_name_ar.trim(),
        };
    }
}

function renderKhatmaView(khatma, Markup) {
    const total = khatma.totalSteps || 30;
    const step = khatma.currentStep || 0;
    const nextJuz = Math.min(30, Math.floor((step / total) * 30) + 1);
    const startInfo = JUZ_STARTS[nextJuz] || { sura: 1, aya: 1, suraName: 'الفاتحة' };

    const message =
        `<b>🎯 رفيق ختمة القرآن الكريم</b>\n\n` +
        `📋 الخطة الحالية: <b>${total} يوماً</b>\n` +
        `📊 التقدم: <b>${step}/${total}</b>\n` +
        `<code>${buildProgressBar(step, total)}</code>\n` +
        `🔥 أيام الالتزام المتتالية: <b>${khatma.streak || 0}</b>\n` +
        `🏆 الختمات المكتملة: <b>${khatma.completedKhatmas || 0}</b>\n\n` +
        `📖 <b>ورد اليوم:</b> الجزء <b>${nextJuz}</b> (يبدأ من سورة ${startInfo.suraName} – آية ${startInfo.aya})`;

    const keyboard = Markup.inlineKeyboard([
        [Markup.button.callback('✅ أتممت ورد اليوم', 'khatma_complete')],
        [Markup.button.callback(`📖 قراءة بداية الجزء ${nextJuz}`, `qread_v_${startInfo.sura}_${startInfo.aya}`)],
        [
            Markup.button.callback('📅 15 يوم', 'khatma_plan_15'),
            Markup.button.callback('📅 30 يوم', 'khatma_plan_30'),
            Markup.button.callback('📅 60 يوم', 'khatma_plan_60'),
        ],
        [
            Markup.button.callback('🤝 الختمات الجماعية للعائلة', 'group_khatma'),
            Markup.button.callback('♻️ ختمة جديدة', 'khatma_reset'),
        ],
        [
            Markup.button.callback('📤 شارك البوت (صدقة جارية)', 'share'),
            Markup.button.callback('القائمة الرئيسية 🏠', 'start'),
        ],
    ]);

    return { message, keyboard };
}

export default async function khatmaButton(client, Markup) {
    async function showKhatma(ctx, edit = false) {
        await saveChatFromCtx(ctx, client);
        const record = readChatRecord(ctx?.chat?.id) || {};
        const khatma = record.khatma || { totalSteps: 30, currentStep: 0, streak: 0, completedKhatmas: 0 };
        const { message, keyboard } = renderKhatmaView(khatma, Markup);

        if (edit) {
            await ctx.editMessageText(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup }).catch(() => {});
        } else {
            await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
        }
    }

    client.action('khatma', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await showKhatma(ctx, false);
    });

    client.action(/^khatma_plan_(15|30|60)$/, async (ctx) => {
        const plan = Number(ctx.match[1]);
        await saveChatFromCtx(ctx, client);
        updateChatRecord(ctx?.chat?.id, (data) => {
            data.khatma = data.khatma || { currentStep: 0, streak: 0, completedKhatmas: 0 };
            data.khatma.totalSteps = plan;
            if (data.khatma.currentStep >= plan) data.khatma.currentStep = 0;
        });
        await ctx.answerCbQuery(`✅ تم اختيار خطة ${plan} يوماً`).catch(() => {});
        await showKhatma(ctx, true);
    });

    client.action('khatma_complete', async (ctx) => {
        await saveChatFromCtx(ctx, client);
        const today = getTodayStr();
        let finishedKhatma = false;

        updateChatRecord(ctx?.chat?.id, (data) => {
            const k = data.khatma || { totalSteps: 30, currentStep: 0, streak: 0, completedKhatmas: 0 };
            k.currentStep += 1;
            if (k.lastCompletedDate !== today) {
                k.streak = computeNextStreak(k.lastCompletedDate, k.streak, today);
                k.lastCompletedDate = today;
            }
            if (k.currentStep >= k.totalSteps) {
                k.completedKhatmas = (k.completedKhatmas || 0) + 1;
                k.currentStep = 0;
                finishedKhatma = true;
            }
            data.khatma = k;
        });

        await ctx
            .answerCbQuery(
                finishedKhatma ? '🎉 مبارك! أتممت ختمة القرآن الكريم بالكامل!' : '✅ أحسنت! تم تسجيل ورد اليوم'
            )
            .catch(() => {});
        await showKhatma(ctx, true);

        if (finishedKhatma) {
            const shareLinks = buildShareLinks(
                ctx,
                '🎉 بفضل الله أتممت ختمة القرآن الكريم عبر بوت مكتبتي! ابدأ ختمتك الآن ولك الأجر 🌿'
            );
            const congratsKeyboard = Markup.inlineKeyboard([
                ...buildSocialShareRows(Markup, shareLinks),
                [Markup.button.callback('🏅 أوسمتي وإنجازاتي', 'my_achievements')],
            ]);
            await ctx
                .reply(
                    '🎉 <b>مبارك لك إتمام ختمة القرآن الكريم!</b>\n\n' +
                        'تقبّل الله منك وجعله شفيعاً لك يوم القيامة 🤍\n' +
                        'شارك البوت الآن مع أهلك وأصدقائك ليكون لك مثل أجر كل من يبدأ ختمته بسببك:',
                    { parse_mode: 'HTML', reply_markup: congratsKeyboard.reply_markup }
                )
                .catch(() => {});
        }
    });

    client.action('khatma_reset', async (ctx) => {
        updateChatRecord(ctx?.chat?.id, (data) => {
            data.khatma = {
                totalSteps: data.khatma?.totalSteps || 30,
                currentStep: 0,
                streak: 0,
                completedKhatmas: data.khatma?.completedKhatmas || 0,
            };
        });
        await ctx.answerCbQuery('♻️ تم بدء ختمة جديدة من الجزء الأول').catch(() => {});
        await showKhatma(ctx, true);
    });
}
