import { Telegraf, Markup, Scenes, session } from 'telegraf';
import fs from 'fs-extra';
import path from 'path';
import moment from 'moment-hijri';
import WizardScene from './WizardScene/index.js';
import join_left from './module/join_left.js';
import EventText from './module/EventText.js';
import EventTextChannel from './module/EventTextChannel.js';
import command from './command/index.js';
import button from "./button/index.js";
import error_handling from './module/error_handling.js';
import scheduling_messages from './module/scheduling_messages.js';
import commandAdmin from './commandAdmin.js';
import inlineQueryHandler from './module/inlineQuery.js';
import { closeBrowserPool } from './module/browserPool.js';
import { installLogBuffer } from './module/logBuffer.js';
import { isBlockedUser } from './module/blocklist.js';
import { runInteractiveInstaller } from './module/installer.js';
import { loadConfig } from './module/configStore.js';
import { startHealthMonitor, reportCriticalError } from './module/healthMonitor.js';
import startDashboard from './dashboard/server.js';

installLogBuffer();

const __dirname = path.resolve();

async function teleAltaqwaa() {

    // بداية npm

    const pkg = await fs.readJson(path.join(__dirname, './package.json'));
    console.log(`maktbti_bot v${pkg?.version} ready! ${moment().locale('en-EN').format('LT')}`)

    // مجلد قاعدة البيانات

    fs.existsSync(path.join(__dirname, './database')) ? true :
        fs.mkdirSync(path.join(__dirname, './database'), { recursive: true });

    const isSetupOnly = process.argv.includes('--setup');
    if (isSetupOnly) {
        await runInteractiveInstaller({ force: true });
        process.exit(0);
    }

    const config = await runInteractiveInstaller();
    const options = { channelMode: true, voting: true };
    const client = new Telegraf(config?.token_telegram, options);
    const stage = new Scenes.Stage(WizardScene);
    client.use((ctx, next) => {
        // السماح لأحداث الحظر/المغادرة (my_chat_member) بالمرور لتنظيف بيانات المستخدم فوراً حتى لو كان في قائمة الحظر
        const memberStatus = ctx?.update?.my_chat_member?.new_chat_member?.status;
        if (memberStatus === 'left' || memberStatus === 'kicked') return next();
        const uid = ctx?.from?.id ?? ctx?.chat?.id;
        if (uid !== undefined && isBlockedUser(uid)) return;
        return next();
    });
    client.use(session());
    client.use(stage.middleware());

    // الأحداث

    await commandAdmin(client, config);
    await command(client, Markup, config);
    await button(client, Markup);
    await join_left(client);
    await EventText(client);
    await EventTextChannel(client);
    await inlineQueryHandler(client);

    // جدولة الرسائل

    const schedulerInterval = await scheduling_messages(client);

    // لوحة التحكم الويب (bot.walid-fekry.com)

    const liveConfig = loadConfig();
    const dashboardServer = liveConfig?.dashboardEnabled === false ? null : startDashboard(client, liveConfig);
    const healthMonitorInterval = startHealthMonitor(client);

    // ابدأ التطبيق

    client.launch().catch(async (error) => {
        await error_handling(error, client);
    });

    // تجاوز معالجة الأخطاء

    client.catch(async (error) => {
        await error_handling(error, client);
    });

    const shutdown = async (signal) => {
        if (schedulerInterval) clearInterval(schedulerInterval);
        if (healthMonitorInterval) clearInterval(healthMonitorInterval);
        if (dashboardServer) dashboardServer.close();
        await closeBrowserPool();
        client.stop(signal);
    };

    process.once('SIGINT', () => shutdown('SIGINT'));
    process.once('SIGTERM', () => shutdown('SIGTERM'));

}

process.on('unhandledRejection', (reason) => {
    console.error('Unhandled Promise Rejection:', reason?.message || reason);
    reportCriticalError('UnhandledRejection', reason);
});

process.on('uncaughtException', (err) => {
    console.error('Uncaught Exception:', err?.message || err);
    reportCriticalError('UncaughtException', err);
});

await teleAltaqwaa().catch(e => console.error(e?.message || e));