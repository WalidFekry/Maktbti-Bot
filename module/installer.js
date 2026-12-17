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
        return { ok: false, error: 'Unexpected response from Telegram API' };
    } catch (err) {
        const desc = err?.response?.data?.description || err?.message || 'Failed to connect to Telegram API';
        return { ok: false, error: desc };
    }
}

function printChromeInstallGuide() {
    console.log('\n-------------------------------------------------------');
    console.log('Step 3: Google Chrome / Chromium Executable Path');
    console.log('-------------------------------------------------------');
    console.log('The bot uses Chrome/Chromium to generate cards, fatwas, and Islamic images.');
    console.log('\nHow to install Chromium first if not installed yet:');
    if (process.platform === 'win32') {
        console.log('  - Windows: Download Google Chrome from https://www.google.com/chrome');
        console.log('    Typical path: C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
    } else {
        console.log('  - Ubuntu / Debian:');
        console.log('      sudo apt update && sudo apt install -y chromium-browser');
        console.log('      (On newer Debian/Ubuntu: sudo apt install -y chromium)');
        console.log('  - CentOS / Rocky / AlmaLinux:');
        console.log('      sudo dnf install -y chromium');
        console.log('  - Find installed path:');
        console.log('      which chromium-browser || which chromium || which google-chrome');
        console.log('    Typical Linux path: /usr/bin/chromium-browser');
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
        console.error('\n[ERROR] Bot is not configured yet (.maktbti-settings.json not found).');
        console.error('Please run the interactive setup wizard first, then restart the bot:');
        console.error('  npm run setup\n');
        process.exit(1);
    }

    const existing = loadConfig();
    const rl = readline.createInterface({ input, output });

    try {
        console.log('\n=======================================================');
        console.log('  Maktbti-Bot | First-Time Installation & Setup Wizard');
        console.log('=======================================================');
        console.log('Settings are saved securely in .maktbti-settings.json');
        console.log('You can also edit all settings later from the Web Dashboard.\n');

        // 1. Telegram Bot Token
        let token = existing.token_telegram || '';
        let botInfo = existing.botInfo || null;
        console.log('Step 1: Telegram Bot Token');
        console.log('  Get your token from @BotFather using /newbot or /mybots');
        while (true) {
            const promptHint = token ? ' (press Enter to keep current token)' : '';
            const answer = (await rl.question(`> Enter Bot Token${promptHint}: `)).trim();
            const candidate = answer || token;

            if (!isValidBotToken(candidate)) {
                console.log('[ERROR] Invalid token format (expected e.g. 123456789:ABCdef...). Try again.\n');
                continue;
            }

            console.log('Verifying token with Telegram API...');
            const check = await verifyTelegramToken(candidate);
            if (check.ok) {
                token = candidate;
                botInfo = check.botInfo;
                console.log(`[OK] Verified! Bot: @${botInfo.username} (${botInfo.first_name})\n`);
                break;
            }

            console.log(`[WARN] Token verification failed: ${check.error}`);
            const keepAnyway = (await rl.question('Use this token anyway? [y/N]: ')).trim().toLowerCase();
            if (keepAnyway === 'y' || keepAnyway === 'yes') {
                token = candidate;
                break;
            }
        }

        // 2. Owner Username & Numeric ID
        console.log('-------------------------------------------------------');
        console.log('Step 2: Bot Owner / Admin Account');
        console.log('-------------------------------------------------------');
        const defaultUser = existing.BOT_OWNER_USERNAME || '';
        const rawUsername = (
            await rl.question(
                `> Admin Username (without @)${defaultUser ? ` [current: ${defaultUser}]` : ''}: `
            )
        ).trim();
        const ownerUsername = (rawUsername || defaultUser).replace(/^@+/, '');

        const defaultId = existing.BOT_OWNER_ID || DEFAULT_ADMIN_ID;
        console.log('  Tip: Your numeric Telegram ID is used for Dashboard OTP login & admin commands (get it from @userinfobot).');
        let ownerId = defaultId;
        while (true) {
            const rawId = (await rl.question(`> Admin Numeric User ID [default: ${defaultId}]: `)).trim();
            if (!rawId) {
                ownerId = defaultId;
                break;
            }
            if (/^\d+$/.test(rawId)) {
                ownerId = Number(rawId);
                break;
            }
            console.log('[ERROR] User ID must be numbers only (e.g. 351688450).');
        }

        // 3. Chrome / Chromium Executable Path
        printChromeInstallGuide();
        const detected = detectChromePaths();
        const defaultChrome = existing.executablePath || detected[0] || (process.platform === 'win32' ? '' : '/usr/bin/chromium-browser');
        if (detected.length > 0) {
            console.log(`[OK] Auto-detected browser: ${detected.join(' | ')}`);
        }

        let executablePath = defaultChrome;
        while (true) {
            const hint = defaultChrome ? ` [default: ${defaultChrome}]` : ' (leave empty to use bundled Puppeteer Chromium)';
            const rawPath = (await rl.question(`> Chrome / Chromium path${hint}: `)).trim();
            const chosen = rawPath || defaultChrome;

            if (!chosen) {
                executablePath = '';
                console.log('[INFO] Using default bundled Puppeteer browser.\n');
                break;
            }
            if (fs.existsSync(chosen)) {
                executablePath = chosen;
                console.log(`[OK] Verified browser binary at: ${executablePath}\n`);
                break;
            }
            console.log(`[WARN] File not found at: ${chosen}`);
            const confirmMissing = (await rl.question('Save this path anyway? (y = save / n = retry / skip = leave empty): '))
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
        console.log('-------------------------------------------------------');
        console.log('Step 4: Web Dashboard');
        console.log('-------------------------------------------------------');
        const defaultDash = existing.dashboardEnabled !== false;
        const enableAnswer = (
            await rl.question(`> Enable Web Dashboard? [${defaultDash ? 'Y/n' : 'y/N'}]: `)
        )
            .trim()
            .toLowerCase();
        const dashboardEnabled =
            enableAnswer === '' ? defaultDash : enableAnswer === 'y' || enableAnswer === 'yes';

        let dashboardHost = existing.dashboardHost || '127.0.0.1';
        let dashboardPort = Number(existing.dashboardPort || 3000);
        if (dashboardEnabled) {
            const portAnswer = (await rl.question(`> Dashboard Port [default: ${dashboardPort}]: `)).trim();
            if (portAnswer && /^\d+$/.test(portAnswer)) {
                dashboardPort = Number(portAnswer);
            }
            const hostAnswer = (await rl.question(`> Dashboard Host [default: ${dashboardHost}]: `)).trim();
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

        console.log('\n=======================================================');
        console.log('[OK] Setup completed! Saved to .maktbti-settings.json');
        console.log(`  Bot       : ${botInfo?.username ? `@${botInfo.username}` : 'Configured'}`);
        console.log(`  Admin     : ${saved.BOT_OWNER_USERNAME ? `@${saved.BOT_OWNER_USERNAME} ` : ''}(ID: ${saved.BOT_OWNER_ID})`);
        console.log(`  Browser   : ${saved.executablePath || 'Puppeteer Bundled'}`);
        console.log(`  Dashboard : ${saved.dashboardEnabled ? `Enabled at http://${saved.dashboardHost}:${saved.dashboardPort}` : 'Disabled'}`);
        console.log('  Tip       : Edit settings anytime in the Web Dashboard or run: npm run setup');
        console.log('=======================================================\n');

        return saved;
    } finally {
        rl.close();
    }
}
