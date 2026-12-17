import { Scenes, Markup } from 'telegraf';
import { checkCardRateLimit, generateAyahCard } from '../module/cardStudio.js';
import { createSadaqahEntry } from '../button/community.js';
import escapeHtml from '../module/escapeHtml.js';
import { getDisplayName, getEffectiveFooterName } from '../module/userPrefs.js';

const backButton = Markup.inlineKeyboard([
    [Markup.button.callback('🔙 المجتمع والختمات', 'community_hub')],
    [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
]);

export default new Scenes.WizardScene(
    'sadaqah_card',
    async (ctx) => {
        const keyboard = Markup.inlineKeyboard([
            [Markup.button.callback('🕊️ صدقة جارية ودعاء لمتوفى', 'sdq_type_deceased')],
            [Markup.button.callback('💝 إهداء ذكر ودعاء لصديق/عزيز', 'sdq_type_friend')],
            [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
        ]);
        await ctx.reply(
            '<b>💝 بطاقة صدقة جارية أو إهداء ذكر لصديق</b>\n\n' +
                'اختر نوع البطاقة والرابط الذي تريد إنشاءه ومشاركته 🌿:',
            { parse_mode: 'HTML', reply_markup: keyboard.reply_markup }
        );
        return ctx.wizard.next();
    },
    async (ctx, next) => {
        const data = ctx.callbackQuery?.data;
        if (data === 'sdq_type_deceased' || data === 'sdq_type_friend') {
            await ctx.answerCbQuery().catch(() => {});
            ctx.wizard.state.sdqType = data === 'sdq_type_deceased' ? 'deceased' : 'friend';
            const prompt =
                ctx.wizard.state.sdqType === 'deceased'
                    ? '🕊️ أرسل الآن <b>اسم المتوفى</b> (مثل: <code>والدي محمد رحمه الله</code>):'
                    : '💝 أرسل الآن <b>اسم الشخص</b> الذي تهديه الذكر (مثل: <code>أخي أحمد</code>):';
            await ctx.reply(prompt, { parse_mode: 'HTML', reply_markup: backButton.reply_markup });
            return ctx.wizard.next();
        }
        if (ctx.callbackQuery) {
            await ctx.scene.leave();
            return next();
        }
        return ctx.scene.enter('start');
    },
    async (ctx, next) => {
        if (ctx.callbackQuery) {
            await ctx.scene.leave();
            return next();
        }
        const targetName = ctx?.message?.text?.trim();
        if (!targetName || targetName.length < 2) {
            await ctx.reply('❌ يرجى إرسال اسم صالح (حرفين على الأقل):', { reply_markup: backButton.reply_markup });
            return ctx.wizard.selectStep(2);
        }

        const sdqType = ctx.wizard.state.sdqType || 'friend';
        const creatorName = getDisplayName(ctx);
        const creatorId = ctx?.from?.id || ctx?.chat?.id;
        const footerName = getEffectiveFooterName(ctx);
        const entry = createSadaqahEntry({ type: sdqType, targetName, creatorName, creatorId });
        const botUser = ctx?.botInfo?.username || 'maktbti_bot';
        const shareLink = `https://t.me/${botUser}?start=sdq_${entry.id}`;

        const isDeceased = sdqType === 'deceased';
        const mainText = isDeceased
            ? `اللَّهُمَّ اغْفِرْ لِـ ${entry.targetName}\nوَارْحَمْهُ وَاعْفُ عَنْهُ وَأَكْرِمْ نُزُلَهُ\nوَاجْعَلْ قَبْرَهُ رَوْضَةً مِنْ رِيَاضِ الْجَنَّةِ`
            : `إهداء دعوة طيبة إلى ${entry.targetName}\nاللَّهُمَّ بَارِكْ لَهُ فِي عُمُرِهِ وَرِزْقِهِ\nوَاشْرَحْ صَدْرَهُ وَارْزُقْهُ السَّعَادَةَ وَالتَّوْفِيقَ`;

        const caption =
            `${isDeceased ? '🕊️' : '💝'} <b>تم إنشاء البطاقة والرابط بنجاح!</b>\n\n` +
            `🔗 <b>رابط المشاركة التفاعلي (ليدعو له كل من يفتحه):</b>\n${shareLink}\n\n` +
            `#بوت_مكتبتي | @${botUser}`;

        const shareText = isDeceased
            ? `🕊️ صدقة جارية ودعاء لـ ${entry.targetName} — ادخل وادعُ له ولك الأجر 🌿`
            : `💝 إهداء ذكر ودعاء طيب إلى ${entry.targetName} عبر بوت مكتبتي 🌿`;
        const tgSadaqahLink = `https://t.me/share/url?url=${encodeURIComponent(shareLink)}&text=${encodeURIComponent(shareText)}`;
        const waSadaqahLink = `https://wa.me/?text=${encodeURIComponent(`${shareText}\n\n${shareLink}`)}`;
        const fbSadaqahLink = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareLink)}&quote=${encodeURIComponent(shareText)}`;

        const doneKeyboard = Markup.inlineKeyboard([
            [Markup.button.url('📤 مشاركة في تيليجرام', tgSadaqahLink)],
            [
                Markup.button.url('💬 مشاركة في واتساب', waSadaqahLink),
                Markup.button.url('📘 مشاركة في فيسبوك', fbSadaqahLink),
            ],
            [
                Markup.button.callback('🔄 إنشاء بطاقة أخرى', 'sadaqah_card'),
                Markup.button.callback('القائمة الرئيسية 🏠', 'start'),
            ],
        ]);

        if (checkCardRateLimit(ctx?.from?.id)) {
            const result = await generateAyahCard({
                title: isDeceased ? 'صدقة جارية ودعاء' : 'إهداء ذكر ودعاء',
                mainText,
                footerName,
                themeKey: isDeceased ? 'midnight' : 'parchment',
            });
            if (result?.success && result?.buffer) {
                await ctx.replyWithPhoto(
                    { source: result.buffer, filename: `sadaqah_${entry.id}.jpeg` },
                    { caption, parse_mode: 'HTML', reply_markup: doneKeyboard.reply_markup }
                );
                return ctx.scene.leave();
            }
        }

        await ctx.reply(`${escapeHtml(mainText)}\n\n${caption}`, {
            parse_mode: 'HTML',
            disable_web_page_preview: true,
            reply_markup: doneKeyboard.reply_markup,
        });
        return ctx.scene.leave();
    }
);
