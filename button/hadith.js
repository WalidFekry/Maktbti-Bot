import { saveChatFromCtx } from '../module/database_telegram.js';
import escapeHtml from '../module/escapeHtml.js';
import { checkCardRateLimit, generateAyahCard } from '../module/cardStudio.js';
import { getEffectiveFooterName } from '../module/userPrefs.js';
import {
    hadiths,
    HADITH_CATEGORIES,
    getHadithCategory,
    getHadithById,
    getRandomHadith,
} from '../module/hadithStore.js';

const HADITHS_PER_PAGE = 8;

function extractCardText(hadith) {
    const raw = hadith.text || '';
    if (raw.length <= 360) return raw;
    const quoted = raw.match(/[«"]([^»"]{40,420})[»"]/);
    if (quoted) return `«${quoted[1].trim()}»`;
    const cut = raw.slice(0, 360);
    const lastSpace = cut.lastIndexOf(' ');
    return `${lastSpace > 200 ? cut.slice(0, lastSpace) : cut}…`;
}

export function formatHadith(hadith, Markup) {
    let message = `<b>📜 ${escapeHtml(hadith.category)} – الحديث (${hadith.id}/${hadiths.length})</b>\n`;
    message += `<b>🏷️ ${escapeHtml(hadith.title)}</b>\n\n`;

    if (hadith.narrator) {
        message += `عن ${escapeHtml(hadith.narrator)} قال: قال رسول الله ﷺ:\n`;
        message += `«${escapeHtml(hadith.text)}»\n\n`;
    } else {
        message += `${escapeHtml(hadith.text)}\n\n`;
    }

    message += `📚 <b>المصدر:</b> ${escapeHtml(hadith.source)}`;
    if (hadith.benefit) {
        message += `\n💡 <b>الفائدة:</b> ${escapeHtml(hadith.benefit)}`;
    }

    const prevId = hadith.id > 1 ? hadith.id - 1 : hadiths.length;
    const nextId = hadith.id < hadiths.length ? hadith.id + 1 : 1;

    const keyboard = Markup.inlineKeyboard([
        [
            Markup.button.callback('➡️ السابق', `hadith_id_${prevId}`),
            Markup.button.callback('🔄 عشوائي', `hadith_rand_${hadith.categoryKey || 'all'}`),
            Markup.button.callback('التالي ⬅️', `hadith_id_${nextId}`),
        ],
        [
            Markup.button.callback('⭐ حفظ في المفضلة', `fav_hadith_${hadith.id}`),
            Markup.button.callback('🎨 بطاقة للحديث', `hadith_card_${hadith.id}`),
        ],
        [
            Markup.button.callback('📋 أقسام الأحاديث', 'hadith_list'),
            Markup.button.callback(`🔍 بحث (1-${hadiths.length})`, 'hadith_search'),
        ],
        [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
    ]);

    return { message, keyboard };
}

function renderCategoryPage(catKey, page, Markup) {
    const cat = getHadithCategory(catKey) || HADITH_CATEGORIES[0];
    const items = cat.items;
    const totalPages = Math.max(1, Math.ceil(items.length / HADITHS_PER_PAGE));
    const safePage = Math.max(1, Math.min(page, totalPages));
    const slice = items.slice((safePage - 1) * HADITHS_PER_PAGE, safePage * HADITHS_PER_PAGE);

    const rows = slice.map((h) => [
        Markup.button.callback(`${h.id}- ${h.title}`.slice(0, 56), `hadith_id_${h.id}`),
    ]);

    const nav = [];
    if (safePage > 1) nav.push(Markup.button.callback('➡️ السابق', `hadith_cat_${cat.key}_${safePage - 1}`));
    if (safePage < totalPages) nav.push(Markup.button.callback('التالي ⬅️', `hadith_cat_${cat.key}_${safePage + 1}`));
    if (nav.length) rows.push(nav);

    rows.push([
        Markup.button.callback('🎲 عشوائي من القسم', `hadith_rand_${cat.key}`),
        Markup.button.callback('🔍 بحث', 'hadith_search'),
    ]);
    rows.push([Markup.button.callback('🔙 جميع أقسام الأحاديث', 'hadith_list')]);
    rows.push([Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')]);

    return {
        message: `<b>${cat.label}</b> — صفحة ${safePage}/${totalPages}\nاختر الحديث لقراءته:`,
        keyboard: Markup.inlineKeyboard(rows),
    };
}

export default async function hadithButton(client, Markup) {
    client.action('hadith', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const random = getRandomHadith();
        const { message, keyboard } = formatHadith(random, Markup);
        await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
    });

    client.action(/^hadith_rand_([a-z]+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const catKey = ctx.match[1] === 'all' ? null : ctx.match[1];
        const random = getRandomHadith(catKey);
        if (!random) return;

        const { message, keyboard } = formatHadith(random, Markup);
        await ctx.editMessageText(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup }).catch(async () => {
            await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
        });
    });

    client.action(/^hadith_id_(\d+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const found = getHadithById(ctx.match[1]);
        if (!found) return;

        const { message, keyboard } = formatHadith(found, Markup);
        await ctx.editMessageText(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup }).catch(async () => {
            await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
        });
    });

    client.action(/^hadith_card_(\d+)$/, async (ctx) => {
        const hadith = getHadithById(ctx.match[1]);
        if (!hadith) {
            await ctx.answerCbQuery('الحديث غير موجود').catch(() => {});
            return;
        }
        if (!checkCardRateLimit(ctx.from?.id)) {
            await ctx.answerCbQuery('⏳ يمكنك تصميم 5 بطاقات كحد أقصى في الساعة. حاول لاحقاً.', { show_alert: true }).catch(() => {});
            return;
        }
        await ctx.answerCbQuery('🎨 جاري تصميم بطاقة الحديث...').catch(() => {});
        try {
            const buffer = await generateAyahCard({
                title: `${hadith.category} — ${hadith.source}`,
                mainText: extractCardText(hadith),
                footerName: getEffectiveFooterName(ctx),
                themeKey: 'emerald',
            });
            const caption =
                `<b>🎨 بطاقة حديث نبوي شريف</b>\n` +
                `📚 ${escapeHtml(hadith.source)}\n\n#بوت_مكتبتي | @maktbti_bot`;
            await ctx.replyWithPhoto(
                { source: buffer },
                {
                    caption,
                    parse_mode: 'HTML',
                    reply_markup: Markup.inlineKeyboard([
                        [
                            Markup.button.callback('📜 قراءة الحديث كاملاً', `hadith_id_${hadith.id}`),
                            Markup.button.callback('🎲 حديث آخر', 'hadith'),
                        ],
                        [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
                    ]).reply_markup,
                }
            );
        } catch (err) {
            console.error('❌ Hadith card generation error:', err?.message || err);
            await ctx.reply('⚠️ تعذر تصميم البطاقة الآن، حاول مرة أخرى لاحقاً.');
        }
    });

    client.action('hadith_list', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const rows = HADITH_CATEGORIES.map((c) => [Markup.button.callback(c.label, `hadith_cat_${c.key}_1`)]);
        rows.push([
            Markup.button.callback('🔍 بحث في الأحاديث', 'hadith_search'),
            Markup.button.callback('🎲 حديث عشوائي', 'hadith'),
        ]);
        rows.push([Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')]);

        const text =
            `<b>📜 مكتبة الأحاديث النبوية الصحيحة (${hadiths.length} حديث موثق)</b>\n\n` +
            `اختر الكتاب الذي تريد تصفحه أو ابحث بالكلمة أو الرقم:`;
        await ctx.editMessageText(text, {
            parse_mode: 'HTML',
            reply_markup: Markup.inlineKeyboard(rows).reply_markup,
        }).catch(async () => {
            await ctx.reply(text, { parse_mode: 'HTML', reply_markup: Markup.inlineKeyboard(rows).reply_markup });
        });
    });

    client.action(/^hadith_cat_([a-z]+)_(\d+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const { message, keyboard } = renderCategoryPage(ctx.match[1], Number(ctx.match[2]), Markup);
        await ctx.editMessageText(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup }).catch(async () => {
            await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
        });
    });

    client.action('hadith_search', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await ctx.scene.enter('hadith');
    });
}
