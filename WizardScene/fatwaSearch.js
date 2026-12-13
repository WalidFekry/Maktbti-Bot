import fs from 'fs-extra';
import path from 'path';
import { Scenes, Markup } from 'telegraf';
import normalizeArabic from '../module/arabicNormalize.js';

const __dirname = path.resolve();
const FATWA_COLLECTIONS = [
    { name: 'نور على الدرب', file: './files/json/fatwas/nur_ealaa_aldarb.json' },
    { name: 'فتاوى الجامع الكبير', file: './files/json/fatwas/fatawaa_aljamie_alkabir.json' },
    { name: 'فتاوى الدروس', file: './files/json/fatwas/fatawaa_aldurus.json' },
];

let fatwaIndex = null;

function getFatwaIndex() {
    if (fatwaIndex) return fatwaIndex;
    fatwaIndex = FATWA_COLLECTIONS.map((col, colIdx) => {
        const items = fs.readJsonSync(path.join(__dirname, col.file));
        return {
            colIdx,
            name: col.name,
            items: items.map((item, itemIdx) => ({
                colIdx,
                itemIdx,
                id: item.id,
                title: item.title || '',
                question: item.question || '',
                answer: item.answer || '',
                audio: item.audio || '',
                link: item.link || '',
                categories: item.categories || [],
                searchText: normalizeArabic(`${item.title || ''} ${item.question || ''}`),
            })),
        };
    });
    return fatwaIndex;
}

export function getFatwaByRef(colIdx, itemIdx) {
    const idx = getFatwaIndex();
    const col = idx[Number(colIdx)];
    if (!col) return null;
    const item = col.items[Number(itemIdx)];
    if (!item) return null;
    return { ...item, collectionName: col.name };
}

export function searchFatwas(queryText, limit = 8) {
    const q = normalizeArabic(queryText);
    if (q.length < 2) return [];
    const tokens = q.split(' ').filter(Boolean);
    const idx = getFatwaIndex();
    const results = [];

    for (const col of idx) {
        for (const item of col.items) {
            if (tokens.every((t) => item.searchText.includes(t))) {
                results.push({ ...item, collectionName: col.name });
                if (results.length >= limit) return results;
            }
        }
    }
    return results;
}

const backButton = Markup.inlineKeyboard([[Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')]]);

export default new Scenes.WizardScene(
    'fatwa_search',
    async (ctx) => {
        const message =
            '<b>🔍 البحث في فتاوى الشيخ ابن باز رحمه الله</b>\n\n' +
            'أرسل كلمة أو موضوعاً للبحث (مثل: <code>الصيام</code>، <code>الوتر</code>، <code>الزكاة</code>، <code>الوضوء</code>):';
        await ctx.reply(message, { parse_mode: 'HTML', reply_markup: backButton.reply_markup });
        return ctx.wizard.next();
    },
    async (ctx, next) => {
        if (ctx.callbackQuery) {
            await ctx.scene.leave();
            return next();
        }
        const body = ctx?.message?.text?.trim();
        if (!body) return ctx.scene.enter('start');

        const matches = searchFatwas(body, 8);
        if (!matches.length) {
            await ctx.reply('❌ لم يتم العثور على فتوى مطابقة. جرّب كلمات أبسط أو مختلفة.', {
                reply_markup: backButton.reply_markup,
            });
            return ctx.wizard.selectStep(1);
        }

        const rows = matches.map((f) => [
            Markup.button.callback(
                `${(f.title || f.question).slice(0, 52)}`,
                `fatwa_view_${f.colIdx}_${f.itemIdx}`
            ),
        ]);
        rows.push([Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')]);

        await ctx.reply(`📚 نتائج البحث في فتاوى ابن باز (أول ${matches.length} نتائج):`, {
            parse_mode: 'HTML',
            reply_markup: Markup.inlineKeyboard(rows).reply_markup,
        });
        return ctx.wizard.selectStep(1);
    }
);
