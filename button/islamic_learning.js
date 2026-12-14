import fs from 'fs-extra';
import path from 'path';
import { saveChatFromCtx } from '../module/database_telegram.js';
import { readChatRecord, updateChatRecord, getEffectiveFooterName } from '../module/userPrefs.js';
import { buildProgressBar, safeEditOrReply } from '../module/uiHelpers.js';
import { checkCardRateLimit, generateAyahCard } from '../module/cardStudio.js';
import escapeHtml from '../module/escapeHtml.js';
import { stories as storiesAll } from './stories.js';

const __dirname = path.resolve();
export const gharibList = fs.readJsonSync(path.join(__dirname, './files/json/gharib_quran.json'));
export const fiqhList = fs.readJsonSync(path.join(__dirname, './files/json/fiqh_cards.json'));
export const ethicsList = fs.readJsonSync(path.join(__dirname, './files/json/islamic_ethics.json'));
const dailySunnahsAll = fs.readJsonSync(path.join(__dirname, './files/json/daily_sunnahs.json'));
export const sunnahList = dailySunnahsAll.filter((s) => s.type === 'sunnah');
export const kinshipList = dailySunnahsAll.filter((s) => s.type === 'kinship');
export const seerahStations = storiesAll.filter((s) => s.category === 'السيرة النبوية');

const FIQH_CATEGORIES = [
    { key: 'taharah', label: '💧 الطهارة والوضوء' },
    { key: 'prayer', label: '🕌 الصلاة وسجود السهو' },
    { key: 'travel', label: '✈️ السفر والجمع والقصر' },
    { key: 'fasting', label: '🌙 أحكام الصيام' },
    { key: 'zakat', label: '💰 الزكاة والصدقة' },
    { key: 'muamalat', label: '🤝 المعاملات والآداب' },
];

function renderLearningHub(Markup) {
    const message =
        `<b>📖 تعلّم الإسلام — مسارات علمية موثقة ومبسطة</b>\n\n` +
        `اختر القسم الذي تريد البدء به اليوم 🌿:`;

    const keyboard = Markup.inlineKeyboard([
        [
            Markup.button.callback(`📖 غريب القرآن (${gharibList.length})`, 'gharib_quran'),
            Markup.button.callback('🧠 مُحفّظ القرآن التفاعلي', 'memorize'),
        ],
        [
            Markup.button.callback(`🌙 رحلة السيرة (${seerahStations.length} محطة)`, 'seerah_journey'),
            Markup.button.callback(`⚖️ الفقه الميسّر (${fiqhList.length})`, 'fiqh_cards'),
        ],
        [
            Markup.button.callback(`🌿 من أخلاق الإسلام (${ethicsList.length})`, 'islamic_ethics'),
            Markup.button.callback(`🌱 سنة نبوية يومية (${sunnahList.length})`, 'daily_sunnah'),
        ],
        [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
    ]);

    return { message, keyboard };
}

function renderGharib(item, revealed, Markup) {
    const idx = gharibList.findIndex((g) => g.id === item.id);
    const prevId = gharibList[(idx - 1 + gharibList.length) % gharibList.length].id;
    const nextId = gharibList[(idx + 1) % gharibList.length].id;

    let message =
        `<b>📖 غريب القرآن الكريم (${item.id}/${gharibList.length})</b>\n\n` +
        `🔤 <b>الكلمة:</b> ${escapeHtml(item.word)}\n` +
        `📜 <b>الآية:</b> ${escapeHtml(item.ayah)} <i>[${escapeHtml(item.ref)}]</i>\n\n`;

    const rows = [];
    if (revealed) {
        message += `✅ <b>المعنى الصحيح:</b>\n${escapeHtml(item.meaning)}\n\n📚 <b>المصدر:</b> ${escapeHtml(item.source)}`;
    } else {
        message += `❓ <b>اختبر نفسك — ما معنى هذه الكلمة؟</b>`;
        const swap = item.id % 2 === 0;
        const optA = swap
            ? Markup.button.callback(`1️⃣ ${item.wrongOption.slice(0, 44)}`, `gharib_ans_${item.id}_0`)
            : Markup.button.callback(`1️⃣ ${item.meaning.slice(0, 44)}`, `gharib_ans_${item.id}_1`);
        const optB = swap
            ? Markup.button.callback(`2️⃣ ${item.meaning.slice(0, 44)}`, `gharib_ans_${item.id}_1`)
            : Markup.button.callback(`2️⃣ ${item.wrongOption.slice(0, 44)}`, `gharib_ans_${item.id}_0`);
        rows.push([optA]);
        rows.push([optB]);
        rows.push([Markup.button.callback('👁️ كشف المعنى مباشرة', `gharib_show_${item.id}`)]);
    }

    rows.push([
        Markup.button.callback('➡️ السابقة', `gharib_id_${prevId}`),
        Markup.button.callback('🎲 عشوائية', 'gharib_quran'),
        Markup.button.callback('التالية ⬅️', `gharib_id_${nextId}`),
    ]);
    rows.push([
        Markup.button.callback('🔙 تعلّم الإسلام', 'learning_hub'),
        Markup.button.callback('القائمة الرئيسية 🏠', 'start'),
    ]);

    return { message, keyboard: Markup.inlineKeyboard(rows) };
}

function renderSeerahStation(stepIndex, record, Markup) {
    const total = seerahStations.length;
    const safeIdx = Math.max(0, Math.min(stepIndex, total - 1));
    const station = seerahStations[safeIdx];
    const progress = record?.seerahJourney || { step: 0, completed: 0 };

    const message =
        `<b>🌙 رحلة السيرة النبوية المتسلسلة — المحطة (${safeIdx + 1}/${total})</b>\n` +
        `<code>${buildProgressBar(Math.min(progress.completed || 0, total), total)}</code>\n\n` +
        `<b>🏷️ ${escapeHtml(station.title)}</b>\n\n` +
        `${escapeHtml(station.body)}\n\n` +
        `💡 <b>الدرس العملي:</b>\n${escapeHtml(station.lesson)}\n\n` +
        `📖 <b>المصدر:</b> ${escapeHtml(station.source)}`;

    const nav = [];
    if (safeIdx > 0) nav.push(Markup.button.callback('➡️ المحطة السابقة', `seerah_step_${safeIdx - 1}`));
    if (safeIdx < total - 1) nav.push(Markup.button.callback('المحطة التالية ⬅️', `seerah_step_${safeIdx + 1}`));

    const rows = [
        [Markup.button.callback('✅ أتممت هذه المحطة (احفظ تقدمي)', `seerah_done_${safeIdx}`)],
    ];
    if (nav.length) rows.push(nav);
    rows.push([
        Markup.button.callback('🔙 تعلّم الإسلام', 'learning_hub'),
        Markup.button.callback('القائمة الرئيسية 🏠', 'start'),
    ]);

    return { message, keyboard: Markup.inlineKeyboard(rows) };
}

function renderFiqhMenu(Markup) {
    const rows = FIQH_CATEGORIES.map((c) => {
        const count = fiqhList.filter((f) => f.catKey === c.key).length;
        return [Markup.button.callback(`${c.label} (${count})`, `fiqh_cat_${c.key}`)];
    });
    rows.push([
        Markup.button.callback('🎲 بطاقة فقهية عشوائية', 'fiqh_rand'),
        Markup.button.callback('🔍 بحث في فتاوى ابن باز', 'fatwas_search'),
    ]);
    rows.push([
        Markup.button.callback('🔙 تعلّم الإسلام', 'learning_hub'),
        Markup.button.callback('القائمة الرئيسية 🏠', 'start'),
    ]);

    const message =
        `<b>⚖️ سلسلة الفقه الميسّر للحياة اليومية (${fiqhList.length} بطاقة عملية)</b>\n\n` +
        `أحكام فقهية يومية مختصرة وموثقة من الكتاب والسنة وفتاوى أهل العلم.\nاختر الباب:`;

    return { message, keyboard: Markup.inlineKeyboard(rows) };
}

function renderFiqhCard(item, Markup) {
    const sameCat = fiqhList.filter((f) => f.catKey === item.catKey);
    const pos = sameCat.findIndex((f) => f.id === item.id);
    const prev = sameCat[(pos - 1 + sameCat.length) % sameCat.length];
    const next = sameCat[(pos + 1) % sameCat.length];

    const message =
        `<b>⚖️ الفقه الميسّر — ${escapeHtml(item.category)} (${pos + 1}/${sameCat.length})</b>\n` +
        `<b>🏷️ ${escapeHtml(item.title)}</b>\n\n` +
        `${escapeHtml(item.ruling)}\n\n` +
        `📚 <b>المصدر:</b> ${escapeHtml(item.source)}`;

    const keyboard = Markup.inlineKeyboard([
        [
            Markup.button.callback('➡️ السابق', `fiqh_id_${prev.id}`),
            Markup.button.callback('🎲 عشوائي', 'fiqh_rand'),
            Markup.button.callback('التالي ⬅️', `fiqh_id_${next.id}`),
        ],
        [
            Markup.button.callback('📋 أبواب الفقه الميسّر', 'fiqh_cards'),
            Markup.button.callback('🔊 بحث بفتاوى ابن باز', 'fatwas_search'),
        ],
        [
            Markup.button.callback('🔙 تعلّم الإسلام', 'learning_hub'),
            Markup.button.callback('القائمة الرئيسية 🏠', 'start'),
        ],
    ]);

    return { message, keyboard };
}

function renderEthicsCard(item, Markup) {
    const idx = ethicsList.findIndex((e) => e.id === item.id);
    const prev = ethicsList[(idx - 1 + ethicsList.length) % ethicsList.length];
    const next = ethicsList[(idx + 1) % ethicsList.length];

    const message =
        `<b>🌿 من أخلاق الإسلام العملية (${item.id}/${ethicsList.length})</b>\n` +
        `<b>🏷️ ${escapeHtml(item.title)}</b>\n\n` +
        `📖 ${escapeHtml(item.ayah)}\n\n` +
        `📜 ${escapeHtml(item.hadith)}\n\n` +
        `🎯 <b>التدريب العملي اليوم:</b>\n${escapeHtml(item.practice)}\n\n` +
        `💡 <b>تأمل:</b> ${escapeHtml(item.reflection)}`;

    const keyboard = Markup.inlineKeyboard([
        [
            Markup.button.callback('➡️ السابق', `ethics_id_${prev.id}`),
            Markup.button.callback('🎲 خُلق آخر', 'islamic_ethics'),
            Markup.button.callback('التالي ⬅️', `ethics_id_${next.id}`),
        ],
        [Markup.button.callback('🎨 بطاقة لهذا الخُلق', `ethics_card_${item.id}`)],
        [
            Markup.button.callback('🔙 تعلّم الإسلام', 'learning_hub'),
            Markup.button.callback('القائمة الرئيسية 🏠', 'start'),
        ],
    ]);

    return { message, keyboard };
}

function renderSunnahCard(item, Markup) {
    const idx = sunnahList.findIndex((s) => s.id === item.id);
    const prev = sunnahList[(idx - 1 + sunnahList.length) % sunnahList.length];
    const next = sunnahList[(idx + 1) % sunnahList.length];

    const message =
        `<b>🌱 سنة نبوية يومية (${idx + 1}/${sunnahList.length})</b>\n` +
        `<b>🏷️ ${escapeHtml(item.title)}</b>\n\n` +
        `${escapeHtml(item.text)}\n\n` +
        `📚 <b>المصدر:</b> ${escapeHtml(item.source)}`;

    const keyboard = Markup.inlineKeyboard([
        [
            Markup.button.callback('➡️ السابقة', `sunnah_id_${prev.id}`),
            Markup.button.callback('🎲 سنة أخرى', 'daily_sunnah'),
            Markup.button.callback('التالية ⬅️', `sunnah_id_${next.id}`),
        ],
        [
            Markup.button.callback('🔙 تعلّم الإسلام', 'learning_hub'),
            Markup.button.callback('القائمة الرئيسية 🏠', 'start'),
        ],
    ]);

    return { message, keyboard };
}

export default async function islamicLearningButton(client, Markup) {
    client.action('learning_hub', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const { message, keyboard } = renderLearningHub(Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    // --- Gharib Al-Quran ---
    client.action('gharib_quran', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const item = gharibList[Math.floor(Math.random() * gharibList.length)];
        const { message, keyboard } = renderGharib(item, false, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action(/^gharib_id_(\d+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const item = gharibList.find((g) => g.id === Number(ctx.match[1]));
        if (!item) return;
        const { message, keyboard } = renderGharib(item, false, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action(/^gharib_show_(\d+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const item = gharibList.find((g) => g.id === Number(ctx.match[1]));
        if (!item) return;
        const { message, keyboard } = renderGharib(item, true, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action(/^gharib_ans_(\d+)_(0|1)$/, async (ctx) => {
        const item = gharibList.find((g) => g.id === Number(ctx.match[1]));
        if (!item) return;
        const correct = ctx.match[2] === '1';
        await ctx
            .answerCbQuery(correct ? '🎉 إجابة صحيحة! أحسنت بارك الله فيك' : '💡 إجابة خاطئة — إليك المعنى الصحيح', {
                show_alert: false,
            })
            .catch(() => {});
        const { message, keyboard } = renderGharib(item, true, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    // --- Seerah Journey (30 sequential stations) ---
    client.action('seerah_journey', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const record = readChatRecord(ctx?.chat?.id) || {};
        const step = record?.seerahJourney?.step || 0;
        const { message, keyboard } = renderSeerahStation(step, record, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action(/^seerah_step_(\d+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const record = readChatRecord(ctx?.chat?.id) || {};
        const { message, keyboard } = renderSeerahStation(Number(ctx.match[1]), record, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action(/^seerah_done_(\d+)$/, async (ctx) => {
        const idx = Number(ctx.match[1]);
        await saveChatFromCtx(ctx, client);
        const nextIdx = Math.min(seerahStations.length - 1, idx + 1);
        const updated = updateChatRecord(ctx?.chat?.id, (data) => {
            const sj = data.seerahJourney || { step: 0, completed: 0 };
            sj.completed = Math.max(sj.completed || 0, idx + 1);
            sj.step = nextIdx;
            data.seerahJourney = sj;
        });
        const finished = idx + 1 >= seerahStations.length;
        await ctx
            .answerCbQuery(finished ? '🎉 مبارك! أتممت رحلة السيرة النبوية (30 محطة)!' : '✅ تم حفظ تقدمك والانتقال للمحطة التالية')
            .catch(() => {});
        const { message, keyboard } = renderSeerahStation(nextIdx, updated || {}, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    // --- Simplified Daily Fiqh Cards ---
    client.action('fiqh_cards', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const { message, keyboard } = renderFiqhMenu(Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action(/^fiqh_cat_([a-z]+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const items = fiqhList.filter((f) => f.catKey === ctx.match[1]);
        if (!items.length) return;
        const { message, keyboard } = renderFiqhCard(items[0], Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action(/^fiqh_id_(\d+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const item = fiqhList.find((f) => f.id === Number(ctx.match[1]));
        if (!item) return;
        const { message, keyboard } = renderFiqhCard(item, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action('fiqh_rand', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const item = fiqhList[Math.floor(Math.random() * fiqhList.length)];
        const { message, keyboard } = renderFiqhCard(item, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    // --- Islamic Ethics ---
    client.action('islamic_ethics', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const item = ethicsList[Math.floor(Math.random() * ethicsList.length)];
        const { message, keyboard } = renderEthicsCard(item, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action(/^ethics_id_(\d+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const item = ethicsList.find((e) => e.id === Number(ctx.match[1]));
        if (!item) return;
        const { message, keyboard } = renderEthicsCard(item, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action(/^ethics_card_(\d+)$/, async (ctx) => {
        const item = ethicsList.find((e) => e.id === Number(ctx.match[1]));
        if (!item) return;
        if (!checkCardRateLimit(ctx?.from?.id)) {
            return ctx.answerCbQuery('⏳ الحد الأقصى 5 بطاقات في الساعة. حاول لاحقاً.', { show_alert: true }).catch(() => {});
        }
        await ctx.answerCbQuery('🎨 جاري تصميم البطاقة...').catch(() => {});
        const result = await generateAyahCard({
            title: `من أخلاق الإسلام — ${item.title}`,
            mainText: `${item.hadith}\n\n${item.reflection}`,
            footerName: getEffectiveFooterName(ctx),
            themeKey: 'emerald',
        });
        if (result?.success && result?.buffer) {
            await ctx.replyWithPhoto(
                { source: result.buffer, filename: `ethics_${item.id}.jpeg` },
                { caption: `🌿 <b>${escapeHtml(item.title)}</b>\n#بوت_مكتبتي | @maktbti_bot`, parse_mode: 'HTML' }
            );
        } else {
            await ctx.reply('⚠️ تعذر إنشاء البطاقة حالياً.');
        }
    });

    // --- Daily Prophetic Sunnahs ---
    client.action('daily_sunnah', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const item = sunnahList[Math.floor(Math.random() * sunnahList.length)];
        const { message, keyboard } = renderSunnahCard(item, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action(/^sunnah_id_(\d+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const item = sunnahList.find((s) => s.id === Number(ctx.match[1]));
        if (!item) return;
        const { message, keyboard } = renderSunnahCard(item, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });
}
