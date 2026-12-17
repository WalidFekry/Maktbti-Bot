import os from 'node:os';
import { loadConfig } from './configStore.js';
import { DEFAULT_ADMIN_ID } from './auth.js';
import escapeHtml from './escapeHtml.js';

function redactSecrets(input) {
    if (!input) return '';
    return String(input).replace(/bot\d+:[A-Za-z0-9_-]+/g, 'bot<REDACTED>');
}

const CHECK_INTERVAL_MS = 5 * 60 * 1000; // فحص الموارد كل 5 دقائق
const DEFAULT_RSS_LIMIT_MB = 750;
const LOW_FREE_MEM_PERCENT = 10;
const LOW_FREE_MEM_MB = 256;
const ALERT_COOLDOWN_MS = 30 * 60 * 1000; // تنبيه واحد كحد أقصى كل 30 دقيقة لكل نوع
const ERROR_BURST_WINDOW_MS = 5 * 60 * 1000;
const ERROR_BURST_THRESHOLD = 5;

let botClient = null;
const lastAlertAt = new Map();
const recentErrors = [];

function getAdminId() {
    const cfg = loadConfig();
    return Number(cfg?.BOT_OWNER_ID || DEFAULT_ADMIN_ID);
}

function canSendAlert(key, cooldownMs = ALERT_COOLDOWN_MS) {
    const prev = lastAlertAt.get(key) || 0;
    if (Date.now() - prev < cooldownMs) return false;
    lastAlertAt.set(key, Date.now());
    return true;
}

export async function sendAdminAlert(key, title, details, cooldownMs = ALERT_COOLDOWN_MS) {
    if (!botClient?.telegram) return false;
    if (!canSendAlert(key, cooldownMs)) return false;

    const adminId = getAdminId();
    const safeTitle = escapeHtml(title);
    const safeDetails = escapeHtml(redactSecrets(details).slice(0, 1200));
    const rssMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
    const freeMb = Math.round(os.freemem() / (1024 * 1024));
    const totalMb = Math.round(os.totalmem() / (1024 * 1024));

    const text =
        `🚨 <b>تنبيه تلقائي — مراقب صحة البوت</b>\n\n` +
        `📌 <b>${safeTitle}</b>\n` +
        `<pre>${safeDetails}</pre>\n` +
        `💾 <b>استهلاك البوت (RAM):</b> ${rssMb} MB\n` +
        `🖥️ <b>الرام المتاح بالسيرفر:</b> ${freeMb} / ${totalMb} MB\n` +
        `🕒 <code>${new Date().toISOString().replace('T', ' ').slice(0, 19)} UTC</code>`;

    try {
        await botClient.telegram.sendMessage(adminId, text, { parse_mode: 'HTML' });
        return true;
    } catch {
        return false;
    }
}

/**
 * Reports an immediate critical failure (Chromium launch failure, uncaught exception, etc.).
 */
export function reportCriticalError(source, err, cooldownMs = 15 * 60 * 1000) {
    const msg = err instanceof Error ? err.message : String(err || 'Unknown error');
    sendAdminAlert(`crit:${source}`, `عطل حرج في: ${source}`, msg, cooldownMs).catch(() => {});
}

/**
 * Tracks unexpected runtime errors and alerts the admin if an error burst occurs (>= 5 in 5 minutes).
 */
export function recordRuntimeError(context, err) {
    const now = Date.now();
    const msg = err instanceof Error ? err.message : String(err || 'Unknown error');
    recentErrors.push({ time: now, context, msg: redactSecrets(msg).slice(0, 200) });

    while (recentErrors.length > 0 && now - recentErrors[0].time > ERROR_BURST_WINDOW_MS) {
        recentErrors.shift();
    }

    if (recentErrors.length >= ERROR_BURST_THRESHOLD) {
        const sample = recentErrors
            .slice(-3)
            .map((e) => `• [${e.context}] ${e.msg}`)
            .join('\n');
        sendAdminAlert(
            'error_burst',
            `تكرار أخطاء غير متوقعة (${recentErrors.length} أخطاء خلال 5 دقائق)`,
            sample,
            ALERT_COOLDOWN_MS
        ).catch(() => {});
    }
}

/**
 * Starts periodic RAM/resource monitoring and attaches process-level crash alert hooks.
 * @param {object} client - Telegraf client instance.
 * @returns {NodeJS.Timeout} Interval handle to clear on shutdown.
 */
export function startHealthMonitor(client) {
    botClient = client;

    const timer = setInterval(() => {
        const cfg = loadConfig();
        const rssLimitMb = Number(cfg?.alertRamMb || DEFAULT_RSS_LIMIT_MB);
        const rssMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
        const freeMb = Math.round(os.freemem() / (1024 * 1024));
        const totalMb = Math.round(os.totalmem() / (1024 * 1024));
        const freePct = totalMb > 0 ? Math.round((freeMb / totalMb) * 100) : 100;

        if (rssMb >= rssLimitMb) {
            sendAdminAlert(
                'high_rss',
                `ارتفاع استهلاك الذاكرة (RAM) للبوت: ${rssMb} MB`,
                `تجاوز استهلاك البوت الحد الآمن (${rssLimitMb} MB).\nيُنصح بمراجعة اللوج أو تنفيذ: pm2 restart Maktbti-Bot`
            ).catch(() => {});
        } else if (freePct <= LOW_FREE_MEM_PERCENT && freeMb <= LOW_FREE_MEM_MB) {
            sendAdminAlert(
                'low_sys_ram',
                `انخفاض شديد في الذاكرة المتاحة بالسيرفر (${freePct}%)`,
                `الذاكرة المتاحة حالياً ${freeMb} MB فقط من أصل ${totalMb} MB.`
            ).catch(() => {});
        }
    }, CHECK_INTERVAL_MS);

    if (typeof timer.unref === 'function') timer.unref();
    return timer;
}
