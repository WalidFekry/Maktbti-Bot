import fs from 'fs-extra';
import path from 'path';
import crypto from 'node:crypto';
import { saveChatFromCtx } from '../module/database_telegram.js';
import { buildProgressBar, getWeekKey, safeEditOrReply } from '../module/uiHelpers.js';
import escapeHtml from '../module/escapeHtml.js';
import { DEFAULT_USER_NAME, getDisplayName } from '../module/userPrefs.js';

const __dirname = path.resolve();
const KHATMA_DB = path.join(__dirname, './database/_group_khatmas.json');
const SADAQAH_DB = path.join(__dirname, './database/_sadaqah_links.json');
const CHALLENGE_DB = path.join(__dirname, './database/_weekly_challenges.json');

const WEEKLY_CHALLENGES = [
    { title: 'تحدي سورة الكهف والصلاة على النبي ﷺ', desc: 'قراءة سورة الكهف كاملة هذا الأسبوع + 100 صلاة على النبي ﷺ يومياً.' },
    { title: 'تحدي أذكار الصباح والمساء 7 أيام', desc: 'المحافظة على أذكار الصباح والمساء كاملة طوال أيام هذا الأسبوع بلا انقطاع.' },
    { title: 'تحدي صلاة الضحى الأسبوعي', desc: 'أداء ركعتي الضحى (صلاة الأوابين) يومياً طوال هذا الأسبوع.' },
    { title: 'تحدي سورة الملك قبل النوم', desc: 'قراءة سورة الملك كل ليلة قبل النوم لمدة 7 ليالٍ متتالية.' },
    { title: 'تحدي صيام الإثنين والخميس', desc: 'إحياء سنة صيام الإثنين والخميس (أو أحدهما) هذا الأسبوع ابتغاء وجه الله.' },
    { title: 'تحدي السنن الرواتب (بيت في الجنة)', desc: 'المحافظة على 12 ركعة سنن رواتب في يومين على الأقل هذا الأسبوع.' },
    { title: 'تحدي صلة الرحم وصدقة السر', desc: 'التواصل مع قريب منقطع + إخراج صدقة خفية لا يعلم بها إلا الله هذا الأسبوع.' },
    { title: 'تحدي 1,000 استغفار في الأسبوع', desc: 'إتمام 1,000 استغفار بقلب حاضر خلال هذا الأسبوع (نحو 150 يومياً).' },
    { title: 'تحدي سلامة اللسان (أسبوع بلا غيبة)', desc: 'مجاهدة النفس على حفظ اللسان من الغيبة والشكوى والجدال طوال الأسبوع.' },
    { title: 'تحدي الوتر كل ليلة', desc: 'ألا تنام ليلة واحدة هذا الأسبوع قبل أن تصلي ولو ركعة وتر واحدة.' },
    { title: 'تحدي حفظ 15 آية جديدة', desc: 'حفظ 3 آيات يومياً لمدة 5 أيام باستخدام مُحفّظ القرآن التفاعلي.' },
    { title: 'تحدي الدعاء بظهر الغيب للمسلمين', desc: 'تخصيص دقيقتين يومياً للدعاء لوالديك وأهلك والمرضى والمهمومين بظهر الغيب.' },
];

function loadJsonMap(filePath) {
    try {
        if (fs.existsSync(filePath)) return fs.readJsonSync(filePath);
    } catch {
        // ignore corrupt file
    }
    return {};
}

function saveJsonMap(filePath, data, maxKeys = 500) {
    try {
        const keys = Object.keys(data);
        if (keys.length > maxKeys) {
            for (const k of keys.slice(0, keys.length - maxKeys)) {
                delete data[k];
            }
        }
        fs.ensureDirSync(path.dirname(filePath));
        fs.writeJsonSync(filePath, data, { spaces: '\t' });
    } catch (err) {
        console.warn('Failed saving community store:', err.message);
    }
}

export function createSadaqahEntry({ type, targetName, creatorName, creatorId }) {
    const db = loadJsonMap(SADAQAH_DB);
    const id = crypto.randomBytes(4).toString('hex');
    db[id] = {
        id,
        type, // 'deceased' | 'friend'
        targetName: targetName.slice(0, 60),
        creatorName: (creatorName || DEFAULT_USER_NAME).slice(0, 40),
        creatorId: creatorId !== undefined && creatorId !== null ? String(creatorId) : undefined,
        dhikrCount: 0,
        createdAt: new Date().toISOString().slice(0, 10),
    };
    saveJsonMap(SADAQAH_DB, db, 1000);
    return db[id];
}

export function renderSadaqahPage(id, Markup) {
    const db = loadJsonMap(SADAQAH_DB);
    const entry = db[id];
    if (!entry) return null;

    const isDeceased = entry.type === 'deceased';
    const header = isDeceased
        ? `🕊️ <b>صدقة جارية ودعاء لـ: ${escapeHtml(entry.targetName)}</b>`
        : `💝 <b>إهداء ذكر ودعاء إلى: ${escapeHtml(entry.targetName)}</b>`;

    const duaText = isDeceased
        ? `«اللَّهُمَّ اغْفِرْ لَهُ وَارْحَمْهُ، وَعَافِهِ وَاعْفُ عَنْهُ، وَأَكْرِمْ نُزُلَهُ، وَوَسِّعْ مُدْخَلَهُ، وَاجْعَلْ قَبْرَهُ رَوْضَةً مِنْ رِيَاضِ الْجَنَّةِ».`
        : `«اللَّهُمَّ بَارِكْ لَهُ فِي عُمُرِهِ وَرِزْقِهِ وَأَهْلِهِ، وَاشْرَحْ صَدْرَهُ، وَارْزُقْهُ السَّعَادَةَ وَالتَّوْفِيقَ فِي الدُّنْيَا وَالآخِرَةِ».`;

    const message =
        `${header}\n` +
        `<i>أُعدّت بواسطة: ${escapeHtml(entry.creatorName)}</i>\n\n` +
        `🤲 ${duaText}\n\n` +
        `🌿 اضغط على الأذكار بالأسفل للمشاركة في الأجر (شارك حتى الآن: <b>${entry.dhikrCount || 0}</b> ذكراً ودعوة):`;

    const keyboard = Markup.inlineKeyboard([
        [
            Markup.button.callback('🤲 آمين + دعوة (+1)', `sdq_inc_${id}`),
            Markup.button.callback('📿 سبحان الله وبحمده (+1)', `sdq_inc_${id}`),
        ],
        [Markup.button.callback('💝 أنشئ بطاقة إهداء باسم من تحب', 'sadaqah_card')],
        [Markup.button.callback('القائمة الرئيسية 🏠', 'start')],
    ]);

    return { message, keyboard };
}

export function renderGroupKhatmaView(code, botUsername, Markup) {
    const db = loadJsonMap(KHATMA_DB);
    const k = db[code];
    if (!k) return null;

    const parts = k.parts || {};
    let doneCount = 0;
    let reservedCount = 0;
    for (let j = 1; j <= 30; j++) {
        if (parts[j]?.status === 'done') doneCount++;
        else if (parts[j]?.status === 'reserved') reservedCount++;
    }

    const link = `https://t.me/${botUsername || 'maktbti_bot'}?start=gk_${code}`;
    const message =
        `<b>📖 ختمة جماعية: ${escapeHtml(k.title)}</b>\n` +
        `👤 أنشأها: <b>${escapeHtml(k.ownerName)}</b>\n` +
        `📊 المكتمل: <b>${doneCount}/30</b> | ⏳ محجوز: <b>${reservedCount}</b>\n` +
        `<code>${buildProgressBar(doneCount, 30)}</code>\n\n` +
        `📌 <b>اضغط على رقم الجزء لحجزه، واضغط عليه مرة أخرى عند إتمامه ✅:</b>\n` +
        `⬜ متاح • ⏳ محجوز • ✅ مكتمل\n\n` +
        `🔗 <b>رابط دعوة العائلة والمجموعة:</b>\n${link}`;

    const rows = [];
    for (let start = 1; start <= 30; start += 5) {
        const row = [];
        for (let j = start; j < start + 5; j++) {
            const st = parts[j]?.status;
            const icon = st === 'done' ? '✅' : st === 'reserved' ? '⏳' : '⬜';
            row.push(Markup.button.callback(`${icon} ${j}`, `gk_tap_${code}_${j}`));
        }
        rows.push(row);
    }

    rows.push([
        Markup.button.callback('🔄 تحديث الحالة', `gk_view_${code}`),
        Markup.button.callback('➕ إنشاء ختمة جديدة', 'gk_create'),
    ]);
    rows.push([
        Markup.button.callback('🔙 المجتمع والختمات', 'community_hub'),
        Markup.button.callback('القائمة الرئيسية 🏠', 'start'),
    ]);

    return { message, keyboard: Markup.inlineKeyboard(rows) };
}

function getCurrentWeeklyChallenge() {
    const weekKey = getWeekKey();
    const weekNum = Number(weekKey.split('-W')[1]) || 1;
    const challenge = WEEKLY_CHALLENGES[(weekNum - 1) % WEEKLY_CHALLENGES.length];
    const db = loadJsonMap(CHALLENGE_DB);
    const entry = db[weekKey] || { participants: [] };
    return { weekKey, challenge, participants: entry.participants || [] };
}

function renderWeeklyChallengeView(userId, Markup) {
    const { weekKey, challenge, participants } = getCurrentWeeklyChallenge();
    const joined = participants.includes(String(userId));

    const message =
        `<b>🏆 تحدي «الصحبة الصالحة» الأسبوعي (${weekKey})</b>\n\n` +
        `📌 <b>${challenge.title}</b>\n` +
        `${challenge.desc}\n\n` +
        `👥 عدد المشاركين حتى الآن: <b>${participants.length}</b> مسلماً 🌿\n` +
        `<i>﴿ وَتَعَاوَنُوا عَلَى الْبِرِّ وَالتَّقْوَىٰ ﴾</i>`;

    const keyboard = Markup.inlineKeyboard([
        [Markup.button.callback(joined ? '✅ أنت مشارك في تحدي هذا الأسبوع!' : '✋ أنا مشارك في التحدي!', 'wchal_join')],
        [
            Markup.button.callback('🔙 المجتمع والختمات', 'community_hub'),
            Markup.button.callback('القائمة الرئيسية 🏠', 'start'),
        ],
    ]);

    return { message, keyboard };
}

function renderCommunityHub(Markup) {
    const message =
        `<b>🤝 المجتمع والختمات الجماعية — وتعاونوا على البر والتقوى</b>\n\n` +
        `شارك الخير مع عائلتك وأصدقائك ومجموعاتك 🌿:`;

    const keyboard = Markup.inlineKeyboard([
        [Markup.button.callback('📖 الختمات الجماعية للعائلة والمجموعات', 'group_khatma')],
        [Markup.button.callback('💝 بطاقة صدقة جارية / إهداء ذكر لصديق', 'sadaqah_card')],
        [Markup.button.callback('🏆 تحدي «الصحبة الصالحة» الأسبوعي', 'weekly_challenge')],
        [
            Markup.button.callback('⁉️ المسابقات الدينية', 'question'),
            Markup.button.callback('🏆 لوحة المتصدرين', 'quiz_leaderboard'),
        ],
        [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
    ]);

    return { message, keyboard };
}

export default async function communityButton(client, Markup) {
    client.action('community_hub', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const { message, keyboard } = renderCommunityHub(Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    // --- Group / Family Khatma ---
    client.action('group_khatma', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);

        const db = loadJsonMap(KHATMA_DB);
        const userId = String(ctx?.from?.id || ctx?.chat?.id);
        const myKhatmas = Object.values(db).filter((k) => k.ownerId === userId).slice(-3);

        const rows = [[Markup.button.callback('➕ إنشاء ختمة جماعية جديدة (30 جزءاً)', 'gk_create')]];
        for (const k of myKhatmas) {
            rows.push([Markup.button.callback(`📖 ${k.title} (${k.code})`, `gk_view_${k.code}`)]);
        }
        rows.push([
            Markup.button.callback('🔙 المجتمع والختمات', 'community_hub'),
            Markup.button.callback('القائمة الرئيسية 🏠', 'start'),
        ]);

        const text =
            `<b>📖 الختمات الجماعية للعائلة والمجموعات</b>\n\n` +
            `أنشئ ختمة قرآن مشتركة من 30 جزءاً، وشارك رابطها مع عائلتك أو مجموعتك أو بنية الصدقة الجارية، ليحجز كل فرد جزءه ويتابع الجميع الإنجاز مباشرة 🌿:`;

        await safeEditOrReply(ctx, text, Markup.inlineKeyboard(rows));
    });

    client.action('gk_create', async (ctx) => {
        await saveChatFromCtx(ctx, client);
        const code = crypto.randomBytes(3).toString('hex');
        const ownerName = getDisplayName(ctx);
        const db = loadJsonMap(KHATMA_DB);
        db[code] = {
            code,
            title: `ختمة ${ownerName}`,
            ownerId: String(ctx?.from?.id || ctx?.chat?.id),
            ownerName,
            createdAt: new Date().toISOString().slice(0, 10),
            parts: {},
        };
        saveJsonMap(KHATMA_DB, db, 500);

        await ctx.answerCbQuery('✅ تم إنشاء الختمة الجماعية! شارك الرابط').catch(() => {});
        const view = renderGroupKhatmaView(code, ctx?.botInfo?.username, Markup);
        if (view) await safeEditOrReply(ctx, view.message, view.keyboard, { disable_web_page_preview: true });
    });

    client.action(/^gk_view_([a-f0-9]+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const view = renderGroupKhatmaView(ctx.match[1], ctx?.botInfo?.username, Markup);
        if (!view) {
            return ctx.reply('❌ هذه الختمة غير موجودة أو انتهت صلاحيتها.');
        }
        await safeEditOrReply(ctx, view.message, view.keyboard, { disable_web_page_preview: true });
    });

    client.action(/^gk_tap_([a-f0-9]+)_(\d+)$/, async (ctx) => {
        const code = ctx.match[1];
        const juz = Number(ctx.match[2]);
        if (juz < 1 || juz > 30) return;

        const db = loadJsonMap(KHATMA_DB);
        const k = db[code];
        if (!k) {
            return ctx.answerCbQuery('❌ الختمة غير موجودة').catch(() => {});
        }
        k.parts = k.parts || {};
        const cur = k.parts[juz];
        const uid = String(ctx?.from?.id || ctx?.chat?.id);
        const uname = getDisplayName(ctx);

        let toast = '';
        if (!cur) {
            k.parts[juz] = { status: 'reserved', byId: uid, byName: uname };
            toast = `⏳ حجزت الجزء ${juz} — تقبّل الله منك! اضغطه مجدداً عند إتمامه`;
        } else if (cur.status === 'reserved') {
            if (cur.byId === uid || k.ownerId === uid) {
                k.parts[juz] = { status: 'done', byId: cur.byId, byName: cur.byName };
                toast = `✅ ما شاء الله! تم إتمام الجزء ${juz}`;
            } else {
                toast = `⏳ الجزء ${juz} محجوز بواسطة ${cur.byName}`;
            }
        } else {
            if (cur.byId === uid || k.ownerId === uid) {
                delete k.parts[juz];
                toast = `⬜ تم إعادة الجزء ${juz} متاحاً`;
            } else {
                toast = `✅ الجزء ${juz} مكتمل بواسطة ${cur.byName}`;
            }
        }

        saveJsonMap(KHATMA_DB, db, 500);
        await ctx.answerCbQuery(toast).catch(() => {});
        const view = renderGroupKhatmaView(code, ctx?.botInfo?.username, Markup);
        if (view) await safeEditOrReply(ctx, view.message, view.keyboard, { disable_web_page_preview: true });
    });

    // --- Sadaqah Jariyah / Gift Dhikr Card ---
    client.action('sadaqah_card', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        await ctx.scene.enter('sadaqah_card');
    });

    client.action(/^sdq_inc_([a-f0-9]+)$/, async (ctx) => {
        const id = ctx.match[1];
        const db = loadJsonMap(SADAQAH_DB);
        if (!db[id]) {
            return ctx.answerCbQuery('❌ الرابط غير موجود').catch(() => {});
        }
        db[id].dhikrCount = (db[id].dhikrCount || 0) + 1;
        saveJsonMap(SADAQAH_DB, db, 1000);
        await ctx.answerCbQuery(`🌿 تقبّل الله منك! (${db[id].dhikrCount})`).catch(() => {});
        const view = renderSadaqahPage(id, Markup);
        if (view) await safeEditOrReply(ctx, view.message, view.keyboard);
    });

    // --- Weekly Good-Deed Challenge ---
    client.action('weekly_challenge', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        const { message, keyboard } = renderWeeklyChallengeView(ctx?.from?.id || ctx?.chat?.id, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });

    client.action('wchal_join', async (ctx) => {
        await saveChatFromCtx(ctx, client);
        const uid = String(ctx?.from?.id || ctx?.chat?.id);
        const weekKey = getWeekKey();
        const db = loadJsonMap(CHALLENGE_DB);
        db[weekKey] = db[weekKey] || { participants: [] };
        let added = false;
        if (!db[weekKey].participants.includes(uid)) {
            db[weekKey].participants.push(uid);
            added = true;
            saveJsonMap(CHALLENGE_DB, db, 26);
        }
        await ctx
            .answerCbQuery(added ? '🎉 أهلاً بك في الصحبة الصالحة! أعانك الله على التحدي' : '✅ أنت مسجّل في تحدي هذا الأسبوع بالفعل')
            .catch(() => {});
        const { message, keyboard } = renderWeeklyChallengeView(uid, Markup);
        await safeEditOrReply(ctx, message, keyboard);
    });
}
