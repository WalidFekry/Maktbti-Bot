import fs from 'fs-extra';
import path from 'path';
import { saveChatFromCtx } from '../module/database_telegram.js';
import { readChatRecord, updateChatRecord } from '../module/userPrefs.js';
import escapeHtml from '../module/escapeHtml.js';

const __dirname = path.resolve();
const mp3quran = fs.readJsonSync(path.join(__dirname, './files/json/mp3quran.json'));
const quran = fs.readJsonSync(path.join(__dirname, './files/json/quran.json'));
const nawawi = fs.readJsonSync(path.join(__dirname, './files/json/nawawi40.json'));

export default async function favoritesButton(client, Markup) {
    async function showFavorites(ctx, edit = false) {
        await saveChatFromCtx(ctx, client);
        const record = readChatRecord(ctx?.chat?.id) || {};
        const fav = record.favorites || { ayahs: [], hadiths: [], readerId: null };
        const reader = fav.readerId ? mp3quran.find((r) => String(r.id) === String(fav.readerId)) : null;

        let message = '<b>⭐ مفضلتي الشخصية</b>\n\n';
        message += `🎙️ <b>القارئ المفضل:</b> ${reader ? escapeHtml(reader.name) : 'لم يتم التحديد بعد'}\n`;
        message += `📖 <b>الآيات المحفوظة:</b> ${fav.ayahs?.length || 0}\n`;
        message += `📜 <b>الأحاديث المحفوظة:</b> ${fav.hadiths?.length || 0}\n`;

        const rows = [];

        if (fav.ayahs?.length) {
            for (const a of fav.ayahs.slice(0, 6)) {
                rows.push([Markup.button.callback(`📖 ${a.label}`, `qread_v_${a.sura}_${a.aya}`)]);
            }
        }
        if (fav.hadiths?.length) {
            for (const h of fav.hadiths.slice(0, 6)) {
                rows.push([Markup.button.callback(`📜 ${h.title}`, `hadith_id_${h.id}`)]);
            }
        }

        rows.push([Markup.button.callback('🎙️ اختيار القارئ المفضل', 'fav_pick_reader')]);
        if ((fav.ayahs?.length || 0) + (fav.hadiths?.length || 0) > 0) {
            rows.push([Markup.button.callback('🗑️ مسح المفضلة', 'fav_clear')]);
        }
        rows.push([Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')]);

        const keyboard = Markup.inlineKeyboard(rows);
        if (edit) {
            await ctx.editMessageText(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup }).catch(() => {});
        } else {
            await ctx.reply(message, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup });
        }
    }

    client.action('favorites', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await showFavorites(ctx, false);
    });

    client.action(/^fav_ayah_(\d+)_(\d+)$/, async (ctx) => {
        await saveChatFromCtx(ctx, client);
        const suraNo = Number(ctx.match[1]);
        const ayaNo = Number(ctx.match[2]);
        const sura = quran.find((s) => Number(s.number) === suraNo);
        if (!sura) return;

        let added = false;
        updateChatRecord(ctx?.chat?.id, (data) => {
            data.favorites = data.favorites || { ayahs: [], hadiths: [], readerId: null };
            data.favorites.ayahs = data.favorites.ayahs || [];
            const idx = data.favorites.ayahs.findIndex((a) => a.sura === suraNo && a.aya === ayaNo);
            if (idx >= 0) {
                data.favorites.ayahs.splice(idx, 1);
                added = false;
            } else {
                data.favorites.ayahs.unshift({ sura: suraNo, aya: ayaNo, label: `سورة ${sura.name} (${ayaNo})` });
                data.favorites.ayahs = data.favorites.ayahs.slice(0, 20);
                added = true;
            }
        });

        await ctx.answerCbQuery(added ? '⭐ تم حفظ الآية في مفضلتك' : '❌ تمت إزالة الآية من المفضلة').catch(() => {});
    });

    client.action(/^fav_hadith_(\d+)$/, async (ctx) => {
        await saveChatFromCtx(ctx, client);
        const hId = Number(ctx.match[1]);
        const hadith = nawawi.find((h) => h.id === hId);
        if (!hadith) return;

        let added = false;
        updateChatRecord(ctx?.chat?.id, (data) => {
            data.favorites = data.favorites || { ayahs: [], hadiths: [], readerId: null };
            data.favorites.hadiths = data.favorites.hadiths || [];
            const idx = data.favorites.hadiths.findIndex((h) => h.id === hId);
            if (idx >= 0) {
                data.favorites.hadiths.splice(idx, 1);
                added = false;
            } else {
                data.favorites.hadiths.unshift({ id: hId, title: hadith.title });
                data.favorites.hadiths = data.favorites.hadiths.slice(0, 20);
                added = true;
            }
        });

        await ctx.answerCbQuery(added ? '⭐ تم حفظ الحديث في مفضلتك' : '❌ تمت إزالة الحديث من المفضلة').catch(() => {});
    });

    client.action('fav_pick_reader', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const sampleReaders = mp3quran.slice(0, 10);
        const rows = [];
        for (let i = 0; i < sampleReaders.length; i += 2) {
            const pair = [Markup.button.callback(sampleReaders[i].name, `fav_reader_${sampleReaders[i].id}`)];
            if (sampleReaders[i + 1]) {
                pair.push(Markup.button.callback(sampleReaders[i + 1].name, `fav_reader_${sampleReaders[i + 1].id}`));
            }
            rows.push(pair);
        }
        rows.push([Markup.button.callback('🔙 الرجوع للمفضلة', 'favorites')]);

        await ctx.editMessageText('<b>🎙️ اختر القارئ المفضل لديك:</b>', {
            parse_mode: 'HTML',
            reply_markup: Markup.inlineKeyboard(rows).reply_markup,
        }).catch(() => {});
    });

    client.action(/^fav_reader_(\d+)$/, async (ctx) => {
        const readerId = Number(ctx.match[1]);
        const reader = mp3quran.find((r) => Number(r.id) === readerId);
        if (!reader) return;

        updateChatRecord(ctx?.chat?.id, (data) => {
            data.favorites = data.favorites || { ayahs: [], hadiths: [], readerId: null };
            data.favorites.readerId = readerId;
        });

        await ctx.answerCbQuery(`✅ تم حفظ القارئ: ${reader.name}`).catch(() => {});
        await showFavorites(ctx, true);
    });

    client.action('fav_clear', async (ctx) => {
        updateChatRecord(ctx?.chat?.id, (data) => {
            data.favorites = { ayahs: [], hadiths: [], readerId: data.favorites?.readerId || null };
        });
        await ctx.answerCbQuery('🗑️ تم مسح الآيات والأحاديث المحفوظة').catch(() => {});
        await showFavorites(ctx, true);
    });
}
