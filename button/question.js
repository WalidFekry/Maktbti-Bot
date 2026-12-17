import fs from 'fs-extra';
import path from 'path';
import { saveChatFromCtx } from '../module/database_telegram.js';
import get_database_telegram from '../module/get_database_telegram.js';
import qimg, { getQuizCategories } from '../module/qimg/qimg.js';
import escapeHtml from '../module/escapeHtml.js';
import { DEFAULT_USER_NAME, getDisplayName } from '../module/userPrefs.js';
import { isBlockedUser } from '../module/blocklist.js';

const __dirname = path.resolve();
const activePolls = new Map();
const MAX_TRACKED_POLLS = 1000;
const quizCache = new Map();
const MAX_QUIZ_CACHE = 500;

function cacheQuiz(divID, quizData) {
    const key = String(divID);
    if (quizCache.size >= MAX_QUIZ_CACHE) {
        const oldestKey = quizCache.keys().next().value;
        quizCache.delete(oldestKey);
    }
    quizCache.set(key, quizData);
}

function trackPoll(pollId, correctOptionId) {
    if (!pollId) return;
    if (activePolls.size >= MAX_TRACKED_POLLS) {
        const oldestKey = activePolls.keys().next().value;
        activePolls.delete(oldestKey);
    }
    activePolls.set(pollId, { correctOptionId });
}

function recordQuizAnswer(user, isCorrect) {
    if (user?.is_bot) return;
    const userId = user?.id;
    if (userId === undefined || userId === null || !/^-?\d+$/.test(String(userId))) return;
    const dbPath = path.join(__dirname, `./database/${userId}.json`);
    const data = fs.existsSync(dbPath)
        ? fs.readJsonSync(dbPath)
        : {
              id: userId,
              username: user?.username,
              name: getDisplayName(user),
              type: 'private',
              evenPost: false,
              quizOnly: true,
              permissions: {},
          };

    const stats = data.quizStats || { score: 0, streak: 0, bestStreak: 0, answered: 0 };
    stats.answered += 1;
    if (isCorrect) {
        stats.score += 10;
        stats.streak += 1;
        if (stats.streak > stats.bestStreak) stats.bestStreak = stats.streak;
    } else {
        stats.streak = 0;
    }

    data.quizStats = stats;
    if (!data.name) data.name = getDisplayName(user);
    fs.writeJsonSync(dbPath, data, { spaces: '\t' });
}

async function getLeaderboard(limit = 10) {
    const users = await get_database_telegram('all', { maxAgeMs: 5 * 60 * 1000 });
    const entries = [];

    for (const data of users) {
        if (isBlockedUser(data?.id)) continue;
        if (data?.quizStats?.score > 0) {
            entries.push({
                id: data.id,
                name: data.name || (data.username ? `@${data.username}` : DEFAULT_USER_NAME),
                score: data.quizStats.score,
                streak: data.quizStats.streak || 0,
                bestStreak: data.quizStats.bestStreak || 0,
                answered: data.quizStats.answered || 0,
            });
        }
    }

    return entries.sort((a, b) => b.score - a.score).slice(0, limit);
}

async function sendQuizQuestion(ctx, client, Markup, categoryIndex = null) {
    await saveChatFromCtx(ctx, client);
    const Qimg = await qimg(categoryIndex);
    if (!Qimg) return;

    const question = `${Qimg.question}`;
    const options = Qimg.answers.map((answer) => answer.answer);
    const correctAnswerIndex = Qimg.answers.findIndex((answer) => answer.t === 1);
    const questionTEXT = `questionTEXT${Qimg.divID}`;
    const questionAUDIO = `questionAUDIO${Qimg.divID}`;
    cacheQuiz(Qimg.divID, Qimg);

    const nextCallback = categoryIndex !== null ? `quiz_cat_${categoryIndex}` : 'question';
    const but_1 = [Markup.button.callback('🔄 سؤال آخر', nextCallback), Markup.button.callback('📂 التصنيفات', 'quiz_categories')];
    const but_2 = [Markup.button.callback('صوت 🔊', questionAUDIO), Markup.button.callback('نص 📝', questionTEXT)];
    const but_3 = [
        Markup.button.callback('🏆 لوحة المتصدرين', 'quiz_leaderboard'),
        Markup.button.callback('⚔️ تحدَّ صديقك', 'quiz_challenge_link'),
    ];
    const but_4 = [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')];
    const button = Markup.inlineKeyboard([but_1, but_2, but_3, but_4]);

    const MAX_OPTION_LENGTH = 100;
    const MAX_QUESTION_LENGTH = 255;
    const optionsTrimmed = options.map((opt) =>
        opt.length > MAX_OPTION_LENGTH ? opt.slice(0, MAX_OPTION_LENGTH - 1) + '…' : opt
    );

    if (question.length >= MAX_QUESTION_LENGTH || Qimg.question.length >= 85) {
        let message = `<b>#${Qimg?.category?.split(' ')?.join('_')} | #${Qimg?.topic?.split(' ')?.join('_')}</b>\n\n\n\n`;
        message += `<b>${Qimg.question}</b>\n\n`;
        message += Qimg.answers.map((answer, index) => `${index + 1} - ${answer.answer}`).join('\n');
        message += `\n\n\nالإجابة الصحيحة:\n<b>${Qimg.correctAnswer.answer}</b>`;
        await ctx.reply(message, { parse_mode: 'HTML', reply_markup: button.reply_markup });
    } else {
        try {
            const isChannel = ctx?.chat?.type === 'channel';
            const sent = await ctx.replyWithPoll(question, optionsTrimmed, {
                is_anonymous: isChannel,
                allows_multiple_answers: false,
                correct_option_id: correctAnswerIndex,
                type: 'quiz',
                explanation: `الإجابة الصحيحه هي ✔️ : \n${Qimg.correctAnswer.answer}`.slice(0, 200),
                reply_markup: button.reply_markup,
            });
            if (!isChannel) {
                trackPoll(sent?.poll?.id, correctAnswerIndex);
            }
        } catch (err) {
            console.error('❌ Error sending poll:', err.message);
            await ctx.reply('⚠️ حصل خطأ أثناء إرسال السؤال، ممكن يكون أحد الخيارات طويل جدًا.', {
                reply_markup: button.reply_markup,
            });
        }
    }

    await ctx.reply('◃─────•●•─────▹');
}

export async function prepareDailyQuizPayload() {
    const Qimg = await qimg(null);
    if (!Qimg) return null;
    const options = Qimg.answers.map((a) =>
        a.answer.length > 100 ? a.answer.slice(0, 99) + '…' : a.answer
    );
    const correctOptionId = Qimg.answers.findIndex((a) => a.t === 1);
    return { Qimg, options, correctOptionId };
}

export function registerExternalQuizPoll(pollId, correctOptionId) {
    trackPoll(pollId, correctOptionId);
}

export default async (client, Markup) => {
    client.action(/^questionTEXT(.+)$/, async (cbCtx) => {
        const Qimg = quizCache.get(cbCtx.match[1]);
        if (!Qimg) {
            return cbCtx.answerCbQuery('⏳ انتهت صلاحية هذا السؤال، اضغط 🔄 لسؤال جديد.').catch(() => {});
        }
        await cbCtx.answerCbQuery().catch(() => {});
        let message = `<b>${Qimg.question}</b>\n\n`;
        message += Qimg.answers.map((answer, index) => `${index + 1} - ${answer.answer}`).join('\n');
        message += `\n\n\nالإجابة الصحيحة:\n<b>${Qimg.correctAnswer.answer}</b>`;
        await cbCtx.reply(message, { parse_mode: 'HTML' });
    });

    client.action(/^questionAUDIO(.+)$/, async (cbCtx) => {
        const Qimg = quizCache.get(cbCtx.match[1]);
        if (!Qimg) {
            return cbCtx.answerCbQuery('⏳ انتهت صلاحية هذا السؤال، اضغط 🔄 لسؤال جديد.').catch(() => {});
        }
        await cbCtx.answerCbQuery().catch(() => {});
        await cbCtx.replyWithAudio(
            { source: path.join(__dirname, Qimg?.questionAudio), filename: 'السؤال' },
            { parse_mode: 'HTML', caption: `<b>${Qimg.question}</b>` }
        );
        await cbCtx.replyWithAudio(
            { source: path.join(__dirname, Qimg?.correctAnswer.audio), filename: 'الجواب' },
            { parse_mode: 'HTML', caption: `<b>${Qimg.correctAnswer.answer}</b>` }
        );
    });
    client.on('poll_answer', async (ctx) => {
        try {
            const pollAnswer = ctx.update?.poll_answer;
            const tracked = activePolls.get(pollAnswer?.poll_id);
            if (!tracked || !pollAnswer?.user) return;
            const isCorrect = pollAnswer.option_ids?.[0] === tracked.correctOptionId;
            recordQuizAnswer(pollAnswer.user, isCorrect);
        } catch (error) {
            console.error('Error recording poll_answer:', error);
        }
    });

    client.action('question', async (ctx) => {
        try {
            await ctx.answerCbQuery().catch(() => {});
            await sendQuizQuestion(ctx, client, Markup, null);
        } catch (error) {
            console.error(error);
        }
    });

    client.action('quiz_categories', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const cats = getQuizCategories();
        const rows = cats.map((c) => [Markup.button.callback(`📚 ${c.arabicName}`, `quiz_cat_${c.index}`)]);
        rows.push([Markup.button.callback('🎲 سؤال عشوائي من جميع الأقسام', 'question')]);
        rows.push([Markup.button.callback('🏆 لوحة المتصدرين', 'quiz_leaderboard')]);
        rows.push([Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')]);

        await ctx.reply('<b>📂 اختر تصنيف المسابقة الدينية:</b>', {
            parse_mode: 'HTML',
            reply_markup: Markup.inlineKeyboard(rows).reply_markup,
        });
    });

    client.action(/^quiz_cat_(\d+)$/, async (ctx) => {
        try {
            await ctx.answerCbQuery().catch(() => {});
            await sendQuizQuestion(ctx, client, Markup, Number(ctx.match[1]));
        } catch (error) {
            console.error(error);
        }
    });

    client.action('quiz_leaderboard', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const top = await getLeaderboard(10);
        const medals = ['🥇', '🥈', '🥉'];

        let message = '<b>🏆 لوحة المتصدرين – المسابقات الدينية</b>\n\n';
        if (!top.length) {
            message += 'لا توجد نتائج مسجّلة بعد! أجب على أسئلة المسابقة لتتصدر القائمة 🌿';
        } else {
            top.forEach((entry, i) => {
                const badge = medals[i] || `${i + 1}.`;
                message += `${badge} <b>${escapeHtml(entry.name)}</b> — ${entry.score} نقطة (🔥 سلسلة: ${entry.bestStreak})\n`;
            });
        }

        const userId = ctx?.from?.id;
        if (userId && /^-?\d+$/.test(String(userId))) {
            const dbPath = path.join(__dirname, `./database/${userId}.json`);
            if (fs.existsSync(dbPath)) {
                const userData = fs.readJsonSync(dbPath);
                if (userData?.quizStats) {
                    const s = userData.quizStats;
                    message += `\n📊 <b>إحصائياتك:</b> ${s.score} نقطة | الإجابات: ${s.answered} | 🔥 السلسلة الحالية: ${s.streak}`;
                }
            }
        }

        const keyboard = Markup.inlineKeyboard([
            [Markup.button.callback('⁉️ ابدأ سؤالاً جديداً', 'question'), Markup.button.callback('📂 التصنيفات', 'quiz_categories')],
            [Markup.button.callback('⚔️ تحدَّ صديقك برابط', 'quiz_challenge_link')],
            [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
        ]);

        await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
    });

    client.action('quiz_challenge_link', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const userId = ctx?.from?.id;
        let score = 0;
        if (userId && /^-?\d+$/.test(String(userId))) {
            const dbPath = path.join(__dirname, `./database/${userId}.json`);
            if (fs.existsSync(dbPath)) {
                score = fs.readJsonSync(dbPath)?.quizStats?.score || 0;
            }
        }
        const botUser = ctx?.botInfo?.username || 'maktbti_bot';
        const link = `https://t.me/${botUser}?start=quiz_${score}`;
        await ctx.reply(
            `⚔️ <b>رابط التحدي الخاص بك جاهز!</b>\n\n` +
            `رصيدك الحالي: <b>${score}</b> نقطة 🏆\n` +
            `شارك هذا الرابط مع أصدقائك ليتحدوك في المسابقات الدينية:\n\n${link}`,
            { parse_mode: 'HTML', disable_web_page_preview: true }
        );
    });
};
