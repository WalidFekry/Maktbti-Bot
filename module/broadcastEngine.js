import fs from 'fs-extra';
import path from 'path';
import crypto from 'node:crypto';
import { sleep, createBroadcastQueue, isDeadChatError } from './broadcastUtils.js';
import { removeDeadChat } from './database_telegram.js';
import error_handling from './error_handling.js';
import { DEFAULT_ADMIN_ID } from './auth.js';

const __dirname = path.resolve();
const HISTORY_PATH = path.join(__dirname, './database/_broadcast_history.json');
const MAX_HISTORY = 60;
const WAVE_SIZE = 25;
const WAVE_INTERVAL_MS = 1050;

export const sharedBroadcastQueue = createBroadcastQueue();

let activeJob = null;
const sseListeners = new Set();

function emitBroadcastUpdate(payload) {
    const data = `data: ${JSON.stringify(payload)}\n\n`;
    for (const res of sseListeners) {
        try {
            res.write(data);
        } catch {
            sseListeners.delete(res);
        }
    }
}

export function subscribeBroadcastSSE(res) {
    sseListeners.add(res);
    // Send current state immediately on connect
    try {
        res.write(`data: ${JSON.stringify({ type: 'state', job: getActiveBroadcast() })}\n\n`);
    } catch {
        sseListeners.delete(res);
    }
    return () => sseListeners.delete(res);
}

export function getActiveBroadcast() {
    if (!activeJob) return null;
    const { paused, cancelled, ...pub } = activeJob;
    return { ...pub, paused, cancelled };
}

export function controlActiveBroadcast(action) {
    if (!activeJob) return { ok: false, error: 'لا يوجد بث نشط حالياً' };
    if (action === 'pause') {
        activeJob.paused = true;
        activeJob.status = 'paused';
    } else if (action === 'resume') {
        activeJob.paused = false;
        activeJob.status = 'running';
    } else if (action === 'cancel') {
        activeJob.cancelled = true;
        activeJob.paused = false;
        activeJob.status = 'cancelled';
    } else {
        return { ok: false, error: 'إجراء غير معروف' };
    }
    emitBroadcastUpdate({ type: 'state', job: getActiveBroadcast() });
    return { ok: true, job: getActiveBroadcast() };
}

export function getBroadcastHistory() {
    try {
        if (fs.existsSync(HISTORY_PATH)) {
            return fs.readJsonSync(HISTORY_PATH);
        }
    } catch {
        // ignore corrupt file
    }
    return [];
}

export function appendBroadcastHistory(entry) {
    try {
        const list = getBroadcastHistory();
        list.unshift(entry);
        const trimmed = list.slice(0, MAX_HISTORY);
        fs.ensureDirSync(path.dirname(HISTORY_PATH));
        fs.writeJsonSync(HISTORY_PATH, trimmed, { spaces: '\t' });
    } catch (err) {
        console.warn('Failed to save broadcast history:', err.message);
    }
}

async function sendItemWithRetry(client, chatId, payloadConfig, attempt = 1, rateLimitState = null) {
    try {
        const { type, text, media, caption, replyMarkup } = payloadConfig;
        if (type === 'text') {
            const extra = { parse_mode: 'HTML', disable_web_page_preview: true };
            if (replyMarkup) extra.reply_markup = replyMarkup;
            await client.telegram.sendMessage(chatId, text, extra);
        } else {
            const methodMap = {
                photo: 'sendPhoto',
                video: 'sendVideo',
                audio: 'sendAudio',
                document: 'sendDocument',
            };
            const method = methodMap[type];
            if (!method) throw new Error(`Unsupported media type: ${type}`);
            const extra = { parse_mode: 'HTML' };
            if (caption) extra.caption = caption;
            if (replyMarkup) extra.reply_markup = replyMarkup;
            await client.telegram[method](chatId, media, extra);
        }
        return 'sent';
    } catch (error) {
        const desc = error?.response?.description || '';
        const code = error?.response?.error_code;

        if ((code === 429 || desc.includes('Too Many Requests')) && attempt < 5) {
            const retryAfterSec = error.response?.parameters?.retry_after || 5;
            const waitMs = (retryAfterSec + 1) * 1000;
            if (rateLimitState) {
                rateLimitState.pauseUntil = Math.max(rateLimitState.pauseUntil, Date.now() + waitMs);
            }
            await sleep(waitMs);
            return sendItemWithRetry(client, chatId, payloadConfig, attempt + 1, rateLimitState);
        }

        if ((code === 504 || code === 502 || desc.includes('Timeout') || error.code === 'ETIMEDOUT' || error.code === 'ECONNRESET') && attempt < 4) {
            await sleep(3000);
            return sendItemWithRetry(client, chatId, payloadConfig, attempt + 1, rateLimitState);
        }

        if (isDeadChatError(desc)) {
            removeDeadChat(chatId);
            return 'skipped';
        }

        await error_handling(error, client);
        return 'failed';
    }
}

/**
 * Queues and runs a dashboard-initiated broadcast with live SSE progress, pause/cancel support, and history logging.
 */
export function startDashboardBroadcast(client, config, { users, label, type, text, media, caption, buttons }) {
    const adminId = config?.BOT_OWNER_ID ? Number(config.BOT_OWNER_ID) : DEFAULT_ADMIN_ID;

    let replyMarkup;
    if (Array.isArray(buttons) && buttons.length > 0) {
        const rows = buttons
            .filter((b) => b?.text && (b?.url || b?.callback_data))
            .slice(0, 8)
            .map((b) => [
                b.url
                    ? { text: String(b.text).slice(0, 60), url: String(b.url).trim() }
                    : { text: String(b.text).slice(0, 60), callback_data: String(b.callback_data).trim() },
            ]);
        if (rows.length > 0) replyMarkup = { inline_keyboard: rows };
    }

    const jobId = crypto.randomBytes(4).toString('hex');
    const totalWaves = Math.max(1, Math.ceil(users.length / WAVE_SIZE));
    const jobMeta = {
        id: jobId,
        label: label || `dashboard_${type}`,
        type,
        total: users.length,
        sent: 0,
        skipped: 0,
        failed: 0,
        wave: 0,
        totalWaves,
        status: 'queued',
        paused: false,
        cancelled: false,
        startedAt: new Date().toISOString(),
        finishedAt: null,
        preview: (text || caption || '').replace(/<[^>]+>/g, '').slice(0, 120),
    };

    sharedBroadcastQueue(jobMeta.label, async () => {
        activeJob = { ...jobMeta, status: 'running', startedAt: new Date().toISOString() };
        emitBroadcastUpdate({ type: 'state', job: getActiveBroadcast() });

        const rateLimitState = { pauseUntil: 0 };
        const payloadConfig = { type, text, media, caption, replyMarkup };
        const startMs = Date.now();

        for (let i = 0; i < users.length; i += WAVE_SIZE) {
            while (activeJob.paused && !activeJob.cancelled) {
                await sleep(500);
            }
            if (activeJob.cancelled) break;

            const now = Date.now();
            if (rateLimitState.pauseUntil > now) {
                await sleep(rateLimitState.pauseUntil - now);
            }

            const waveStart = Date.now();
            const wave = users.slice(i, i + WAVE_SIZE);
            activeJob.wave = Math.floor(i / WAVE_SIZE) + 1;

            await Promise.allSettled(
                wave.map(async (u) => {
                    const status = await sendItemWithRetry(client, u.id, payloadConfig, 1, rateLimitState);
                    if (status === 'skipped') activeJob.skipped += 1;
                    else if (status === 'failed') activeJob.failed += 1;
                    else activeJob.sent += 1;
                })
            );

            emitBroadcastUpdate({ type: 'state', job: getActiveBroadcast() });

            if (i + WAVE_SIZE < users.length && !activeJob.cancelled) {
                const elapsed = Date.now() - waveStart;
                const waitMs = Math.max(0, WAVE_INTERVAL_MS - elapsed);
                if (waitMs > 0) await sleep(waitMs);
            }
        }

        const durationSec = Math.max(1, Math.round((Date.now() - startMs) / 1000));
        activeJob.status = activeJob.cancelled ? 'cancelled' : 'done';
        activeJob.finishedAt = new Date().toISOString();
        activeJob.durationSec = durationSec;

        const finalRecord = getActiveBroadcast();
        appendBroadcastHistory(finalRecord);
        emitBroadcastUpdate({ type: 'done', job: finalRecord });

        const summary =
            `📢 <b>ملخص بث الداشبورد (${finalRecord.status === 'cancelled' ? 'تم الإلغاء' : 'مكتمل'})</b>\n\n` +
            `📌 النوع: ${finalRecord.label}\n` +
            `✅ تم الإرسال: ${finalRecord.sent}\n` +
            `🚫 محذوف/محظور: ${finalRecord.skipped}\n` +
            `❌ فشل: ${finalRecord.failed}\n` +
            `👥 الإجمالي: ${finalRecord.total}\n` +
            `🕒 المدة: ${durationSec} ثانية`;

        await client.telegram.sendMessage(adminId, summary, { parse_mode: 'HTML' }).catch(() => {});
        activeJob = null;
    }).catch((err) => {
        console.error('❌ Dashboard broadcast error:', err?.message || err);
        activeJob = null;
    });

    return jobMeta;
}
