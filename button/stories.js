import fs from 'fs-extra';
import path from 'path';
import { saveChatFromCtx } from '../module/database_telegram.js';
import normalizeArabic from '../module/arabicNormalize.js';
import escapeHtml from '../module/escapeHtml.js';
import { checkCardRateLimit, generateAyahCard } from '../module/cardStudio.js';
import { getEffectiveFooterName } from '../module/userPrefs.js';

const stories = fs.readJsonSync(path.join(path.resolve(), './files/json/stories.json'));

const CATEGORY_DEFS = [
    { key: 'prophets', name: 'قصص الأنبياء', icon: '🕌' },
    { key: 'seerah', name: 'السيرة النبوية', icon: '🌙' },
    { key: 'sahih', name: 'قصص من الصحيحين', icon: '📜' },
    { key: 'sahaba', name: 'قصص الصحابة', icon: '⚔️' },
    { key: 'sahabiyat', name: 'قصص الصحابيات', icon: '🌸' },
    { key: 'salaf', name: 'قصص القرآن والسلف', icon: '📖' },
    { key: 'wisdom', name: 'مواقف وحكم إسلامية', icon: '💡' },
];

const CATEGORIES = CATEGORY_DEFS.map((cat) => {
    const items = stories.filter((s) => s.category === cat.name);
    return {
        ...cat,
        items,
        count: items.length,
        label: `${cat.icon} ${cat.name} (${items.length})`,
    };
});

const CATEGORY_MAP = new Map(CATEGORIES.map((c) => [c.key, c]));
// Backward-compatible alias for old saved buttons
CATEGORY_MAP.set('quran', CATEGORY_MAP.get('salaf'));

const STORY_BY_ID = new Map(stories.map((s) => [s.id, s]));

const storiesSearchIndex = stories.map((s) => ({
    story: s,
    titleNorm: normalizeArabic(s.title || ''),
    fullNorm: normalizeArabic(`${s.title || ''} ${s.category || ''} ${s.body || ''} ${s.lesson || ''} ${s.source || ''}`),
}));

const STORIES_PER_PAGE = 8;

export function getStoriesCount() {
    return stories.length;
}

export function getStoryById(id) {
    return STORY_BY_ID.get(Number(id)) || null;
}

export function searchStories(queryText, limit = 8) {
    const q = normalizeArabic(queryText);
    if (q.length < 2) return [];
    const tokens = q.split(' ').filter(Boolean);
    const titleMatches = [];
    const bodyMatches = [];

    for (const entry of storiesSearchIndex) {
        if (tokens.every((t) => entry.titleNorm.includes(t))) {
            titleMatches.push(entry.story);
        } else if (tokens.every((t) => entry.fullNorm.includes(t))) {
            bodyMatches.push(entry.story);
        }
    }

    return [...titleMatches, ...bodyMatches].slice(0, limit);
}

export function renderStory(story, Markup) {
    const prevId = story.id > 1 ? story.id - 1 : stories.length;
    const nextId = story.id < stories.length ? story.id + 1 : 1;

    const sourceLine = story.source
        ? `\n\n📖 <b>المصدر:</b> ${escapeHtml(story.source)}`
        : '';

    const message =
        `<b>📚 ${escapeHtml(story.category)} (${story.id}/${stories.length})</b>\n` +
        `<b>🏷️ ${escapeHtml(story.title)}</b>\n\n` +
        `${escapeHtml(story.body)}\n\n` +
        `💡 <b>العبرة المستفادة:</b>\n${escapeHtml(story.lesson)}` +
        sourceLine;

    const keyboard = Markup.inlineKeyboard([
        [
            Markup.button.callback('➡️ السابقة', `story_id_${prevId}`),
            Markup.button.callback('🔄 عشوائية', 'stories'),
            Markup.button.callback('التالية ⬅️', `story_id_${nextId}`),
        ],
        [
            Markup.button.callback('🎨 بطاقة للعبرة', `story_card_${story.id}`),
            Markup.button.callback('🔍 بحث في القصص', 'stories_search'),
        ],
        [Markup.button.callback('📋 أقسام وفهرس القصص', 'stories_list')],
        [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
    ]);

    return { message, keyboard };
}

function renderCategoryPage(catKey, page, Markup) {
    const cat = CATEGORY_MAP.get(catKey) || CATEGORIES[0];
    const items = cat.items;
    const totalPages = Math.max(1, Math.ceil(items.length / STORIES_PER_PAGE));
    const safePage = Math.max(1, Math.min(page, totalPages));
    const slice = items.slice((safePage - 1) * STORIES_PER_PAGE, safePage * STORIES_PER_PAGE);

    const rows = slice.map((s) => [Markup.button.callback(`${s.id}- ${s.title}`, `story_id_${s.id}`)]);

    const nav = [];
    if (safePage > 1) nav.push(Markup.button.callback('➡️ السابق', `stories_cat_${cat.key}_${safePage - 1}`));
    if (safePage < totalPages) nav.push(Markup.button.callback('التالي ⬅️', `stories_cat_${cat.key}_${safePage + 1}`));
    if (nav.length) rows.push(nav);

    rows.push([
        Markup.button.callback('🔍 بحث في القصص', 'stories_search'),
        Markup.button.callback('🔙 جميع الأقسام', 'stories_list'),
    ]);
    rows.push([Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')]);

    return {
        message: `<b>${cat.label}</b> — صفحة ${safePage}/${totalPages}\nاختر القصة لقراءتها:`,
        keyboard: Markup.inlineKeyboard(rows),
    };
}

export default async function storiesButton(client, Markup) {
    client.action('stories', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const random = stories[Math.floor(Math.random() * stories.length)];
        const { message, keyboard } = renderStory(random, Markup);
        await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
    });

    client.action(/^story_id_(\d+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const story = getStoryById(ctx.match[1]);
        if (!story) return;

        const { message, keyboard } = renderStory(story, Markup);
        await ctx.editMessageText(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup }).catch(async () => {
            await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
        });
    });

    client.action(/^story_card_(\d+)$/, async (ctx) => {
        const story = getStoryById(ctx.match[1]);
        if (!story) {
            await ctx.answerCbQuery('القصة غير موجودة').catch(() => {});
            return;
        }
        if (!checkCardRateLimit(ctx.from?.id)) {
            await ctx.answerCbQuery('⏳ يمكنك تصميم 5 بطاقات كحد أقصى في الساعة. حاول لاحقاً.', { show_alert: true }).catch(() => {});
            return;
        }
        await ctx.answerCbQuery('🎨 جاري تصميم بطاقة العبرة...').catch(() => {});
        try {
            const buffer = await generateAyahCard({
                title: `${story.category} — ${story.title}`,
                mainText: story.lesson,
                footerName: getEffectiveFooterName(ctx),
                themeKey: 'parchment',
            });
            const caption =
                `<b>🎨 عبرة من قصة: ${escapeHtml(story.title)}</b>` +
                (story.source ? `\n📖 ${escapeHtml(story.source)}` : '') +
                `\n\n#بوت_مكتبتي | @maktbti_bot`;
            await ctx.replyWithPhoto(
                { source: buffer },
                {
                    caption,
                    parse_mode: 'HTML',
                    reply_markup: Markup.inlineKeyboard([
                        [
                            Markup.button.callback('📖 قراءة القصة', `story_id_${story.id}`),
                            Markup.button.callback('🎲 قصة أخرى', 'stories'),
                        ],
                        [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
                    ]).reply_markup,
                }
            );
        } catch (err) {
            console.error('❌ Story card generation error:', err?.message || err);
            await ctx.reply('⚠️ تعذر تصميم البطاقة الآن، حاول مرة أخرى لاحقاً.');
        }
    });

    client.action('stories_search', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await ctx.scene.enter('stories_search');
    });

    client.action('stories_list', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const rows = CATEGORIES.map((c) => [Markup.button.callback(c.label, `stories_cat_${c.key}_1`)]);
        rows.push([
            Markup.button.callback('🔍 بحث في القصص', 'stories_search'),
            Markup.button.callback('🎲 قصة عشوائية', 'stories'),
        ]);
        rows.push([Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')]);

        const text = `<b>📚 مكتبة القصص الإسلامية (${stories.length} قصة موثقة)</b>\n\nاختر القسم الذي تريد تصفحه أو ابحث بالكلمة أو الرقم:`;
        await ctx.editMessageText(text, {
            parse_mode: 'HTML',
            reply_markup: Markup.inlineKeyboard(rows).reply_markup,
        }).catch(async () => {
            await ctx.reply(text, { parse_mode: 'HTML', reply_markup: Markup.inlineKeyboard(rows).reply_markup });
        });
    });

    client.action(/^stories_cat_([a-z]+)_(\d+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const { message, keyboard } = renderCategoryPage(ctx.match[1], Number(ctx.match[2]), Markup);
        await ctx.editMessageText(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup }).catch(async () => {
            await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
        });
    });
}
