import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import fs from 'fs-extra';
import axios from 'axios';
import {
    loadConfig,
    saveConfig,
    hasValidConfig,
    isValidBotToken,
    detectChromePaths,
} from './configStore.js';
import { DEFAULT_ADMIN_ID } from './auth.js';

async function verifyTelegramToken(token) {
    try {
        const res = await axios.get(`https://api.telegram.org/bot${token}/getMe`, { timeout: 10000 });
        if (res.data?.ok && res.data?.result?.id) {
            return { ok: true, botInfo: res.data.result };
        }
        return { ok: false, error: 'استجابة غير متوقعة من تليجرام' };
    } catch (err) {
        const desc = err?.response?.data?.description || err?.message || 'فشل الاتصال بتليجرام';
        return { ok: false, error: desc };
    }
}

function printChromeInstallGuide() {
    console.log('\n───────────────────────────────────────────────────────');
    console.log('🌐 الخطوة 3: مسار متصفح Google Chrome / Chromium');
    console.log('───────────────────────────────────────────────────────');
    console.log('يحتاج البوت إلى Chrome/Chromium لإنشاء صور البطاقات والفتاوى والأسماء الحسنى.');
    console.log('\n📌 طريقة التثبيت أولاً إذا لم يكن مثبتاً على السيرفر:');
    if (process.platform === 'win32') {
        console.log('  • Windows: قم بتثبيت Google Chrome من https://www.google.com/chrome');
        console.log('    المسار المعتاد: C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
    } else {
        console.log('  • Ubuntu / Debian:');
        console.log('      sudo apt update && sudo apt install -y chromium-browser');
        console.log('      (أو على Debian/Ubuntu الأحدث: sudo apt install -y chromium)');
        console.log('  • CentOS / Rocky / AlmaLinux:');
        console.log('      sudo dnf install -y chromium');
        console.log('  • لمعرفة المسار بعد التثبيت نفّذ: which chromium-browser || which chromium || which google-chrome');
        console.log('    المسار المعتاد في Linux: /usr/bin/chromium-browser');
    }
    console.log('');
}

/**
 * Interactive CLI setup wizard for first-run installation or `npm run setup`.
 * @param {{ force?: boolean }} [options]
 * @returns {Promise<object>} Saved config object.
 */
export async function runInteractiveInstaller({ force = false } = {}) {
    if (!force && hasValidConfig()) {
        return loadConfig();
    }

    if (!input.isTTY) {
        console.error('\n❌ لم يتم إعداد البوت بعد (لا يوجد ملف إعدادات .maktbti-settings.json)!');
        console.error('👉 شغّل أمر الإعداد التفاعلي أولاً من الطرفية ثم أعد تشغيل البوت:');
        console.error('   npm run setup\n');
        process.exit(1);
    }

    const existing = loadConfig();
    const rl = readline.createInterface({ input, output });

    try {
        console.log('\n═══════════════════════════════════════════════════════');
        console.log('🌿 مرحباً بك في معالج تثبيت وإعداد بوت مكتبتي | Maktbti-Bot');
        console.log('═══════════════════════════════════════════════════════');
        console.log('سيتم حفظ الإعدادات بشكل آمن في .maktbti-settings.json ويمكنك تعديلها لاحقاً من الداشبورد.\n');

        // 1. Telegram Bot Token
        let token = existing.token_telegram || '';
        let botInfo = existing.botInfo || null;
        console.log('🔑 الخطوة 1: مفتاح البوت (Telegram Bot Token)');
        console.log('   احصل عليه من @BotFather عبر الأمر /newbot أو /mybots');
        while (true) {
            const promptHint = token ? ' (اضغط Enter للإبقاء على المفتاح الحالي)' : '';
            const answer = (await rl.question(`➡️  أدخل مفتاح البوت${promptHint}: `)).trim();
            const candidate = answer || token;

            if (!isValidBotToken(candidate)) {
                console.log('❌ صيغة المفتاح غير صحيحة (يجب أن يكون مثل 123456789:ABCdef...). حاول مرة أخرى.\n');
                continue;
            }

            console.log('⏳ جاري التحقق من صلاحية المفتاح عبر تليجرام...');
            const check = await verifyTelegramToken(candidate);
            if (check.ok) {
                token = candidate;
                botInfo = check.botInfo;
                console.log(`✅ تم التحقق بنجاح! البوت: @${botInfo.username} (${botInfo.first_name})\n`);
                break;
            }

            console.log(`⚠️ تعذر التحقق من المفتاح: ${check.error}`);
            const keepAnyway = (await rl.question('هل تريد استخدام هذا المفتاح رغم ذلك؟ [y/N]: ')).trim().toLowerCase();
            if (keepAnyway === 'y' || keepAnyway === 'yes') {
                token = candidate;
                break;
            }
        }

        // 2. Owner Username & Numeric ID
        console.log('───────────────────────────────────────────────────────');
        console.log('👤 الخطوة 2: حساب مالك البوت (الأدمن)');
        console.log('───────────────────────────────────────────────────────');
        const defaultUser = existing.BOT_OWNER_USERNAME || '';
        const rawUsername = (
            await rl.question(
                `➡️  يوزر المستخدم (Username بدون @)${defaultUser ? ` [الحالي: ${defaultUser}]` : ''}: `
            )
        ).trim();
        const ownerUsername = (rawUsername || defaultUser).replace(/^@+/, '');

        const defaultId = existing.BOT_OWNER_ID || DEFAULT_ADMIN_ID;
        console.log('   💡 معرّفك الرقمي يُستخدم لإرسال رمز الدخول (OTP) للداشبورد وصلاحيات الأدمن (يمكنك جلبه من @userinfobot).');
        let ownerId = defaultId;
        while (true) {
            const rawId = (await rl.question(`➡️  معرّف التليجرام الرقمي [الافتراضي: ${defaultId}]: `)).trim();
            if (!rawId) {
                ownerId = defaultId;
                break;
            }
            if (/^\d+$/.test(rawId)) {
                ownerId = Number(rawId);
                break;
            }
            console.log('❌ المعرّف يجب أن يكون أرقاماً فقط (مثال: 351688450).');
        }

        // 3. Chrome / Chromium Executable Path
        printChromeInstallGuide();
        const detected = detectChromePaths();
        const defaultChrome = existing.executablePath || detected[0] || (process.platform === 'win32' ? '' : '/usr/bin/chromium-browser');
        if (detected.length > 0) {
            console.log(`✅ تم اكتشاف متصفح مثبت تلقائياً في: ${detected.join(' | ')}`);
        }

        let executablePath = defaultChrome;
        while (true) {
            const hint = defaultChrome ? ` [الافتراضي: ${defaultChrome}]` : ' (اتركه فارغاً لاستخدام Chromium المدمج مع Puppeteer)';
            const rawPath = (await rl.question(`➡️  مسار Google Chrome / Chromium${hint}: `)).trim();
            const chosen = rawPath || defaultChrome;

            if (!chosen) {
                executablePath = '';
                console.log('ℹ️ سيتم استخدام متصفح Puppeteer الافتراضي.\n');
                break;
            }
            if (fs.existsSync(chosen)) {
                executablePath = chosen;
                console.log(`✅ تم التحقق من وجود المتصفح في: ${executablePath}\n`);
                break;
            }
            console.log(`⚠️ لم يتم العثور على ملف في المسار: ${chosen}`);
            const confirmMissing = (await rl.question('هل تريد حفظ هذا المسار على أي حال؟ (y للحفظ / n لإعادة الإدخال / skip لتجاهل المسار): '))
                .trim()
                .toLowerCase();
            if (confirmMissing === 'y' || confirmMissing === 'yes') {
                executablePath = chosen;
                break;
            }
            if (confirmMissing === 'skip') {
                executablePath = '';
                break;
            }
        }

        // 4. Dashboard Activation
        console.log('───────────────────────────────────────────────────────');
        console.log('🖥️ الخطوة 4: تفعيل لوحة التحكم (Dashboard)');
        console.log('───────────────────────────────────────────────────────');
        const defaultDash = existing.dashboardEnabled !== false;
        const enableAnswer = (
            await rl.question(`➡️  هل تريد تفعيل لوحة التحكم؟ [${defaultDash ? 'Y/n' : 'y/N'}]: `)
        )
            .trim()
            .toLowerCase();
        const dashboardEnabled =
            enableAnswer === '' ? defaultDash : enableAnswer === 'y' || enableAnswer === 'yes';

        let dashboardHost = existing.dashboardHost || '127.0.0.1';
        let dashboardPort = Number(existing.dashboardPort || 3000);
        if (dashboardEnabled) {
            const portAnswer = (await rl.question(`➡️  بورت لوحة التحكم [الافتراضي: ${dashboardPort}]: `)).trim();
            if (portAnswer && /^\d+$/.test(portAnswer)) {
                dashboardPort = Number(portAnswer);
            }
            const hostAnswer = (await rl.question(`➡️  عنوان الاستماع Host [الافتراضي: ${dashboardHost}]: `)).trim();
            if (hostAnswer) {
                dashboardHost = hostAnswer;
            }
        }

        const saved = saveConfig({
            token_telegram: token,
            BOT_OWNER_USERNAME: ownerUsername,
            BOT_OWNER_ID: ownerId,
            executablePath: executablePath || undefined,
            dashboardEnabled,
            dashboardHost,
            dashboardPort,
            ...(botInfo ? { botInfo } : {}),
        });

        console.log('\n═══════════════════════════════════════════════════════');
        console.log('✅ تم حفظ الإعدادات بنجاح في .maktbti-settings.json!');
        console.log(`🤖 البوت: ${botInfo?.username ? `@${botInfo.username}` : 'جاهز'}`);
        console.log(`👤 الأدمن: ${saved.BOT_OWNER_USERNAME ? `@${saved.BOT_OWNER_USERNAME} ` : ''}(ID: ${saved.BOT_OWNER_ID})`);
        console.log(`🌐 المتصفح: ${saved.executablePath || 'Puppeteer المدمج'}`);
        console.log(`🖥️ لوحة التحكم: ${saved.dashboardEnabled ? `مفعّلة على http://${saved.dashboardHost}:${saved.dashboardPort}` : 'معطّلة'}`);
        console.log('💡 يمكنك تعديل جميع هذه الإعدادات لاحقاً من صفحة "إعدادات البوت" في الداشبورد أو عبر: npm run setup');
        console.log('═══════════════════════════════════════════════════════\n');

        return saved;
    } finally {
        rl.close();
    }
}
