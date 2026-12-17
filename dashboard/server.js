import http from 'node:http';
import crypto from 'node:crypto';
import os from 'node:os';
import fs from 'fs-extra';
import path from 'path';
import axios from 'axios';
import { DEFAULT_ADMIN_ID } from '../module/auth.js';
import { loadConfig, saveConfig, getSanitizedConfig, isValidBotToken } from '../module/configStore.js';
import get_database_telegram, { invalidateDatabaseCache } from '../module/get_database_telegram.js';
import { createZipBuffer, extractZipBuffer } from '../module/zipUtils.js';
import { removeDeadChat, purgeOrphanCommunityData } from '../module/database_telegram.js';
import { readChatRecord, updateChatRecord } from '../module/userPrefs.js';
import { NOTIFICATION_TOPICS, isSubscribed } from '../button/notification_settings.js';
import {
    getSchedulerSnapshot,
    setSchedulerOverride,
    setGlobalHijriOffset,
    getGlobalHijriOffset,
} from '../module/schedulerState.js';
import {
    startDashboardBroadcast,
    getActiveBroadcast,
    controlActiveBroadcast,
    subscribeBroadcastSSE,
    getBroadcastHistory,
} from '../module/broadcastEngine.js';
import { getRecentLogs, clearLogs } from '../module/logBuffer.js';
import { getTomorrowFastingReminder, getHijriParts } from '../module/smartCalendar.js';
import { blockUser, unblockUser, getBlocklist, isBlockedUser } from '../module/blocklist.js';
import {
    getTemplates,
    addTemplate,
    deleteTemplate,
    getScheduledBroadcasts,
    addScheduledBroadcast,
    deleteScheduledBroadcast,
    claimDueScheduledBroadcasts,
    recordDailyMetricSnapshot,
    getDailyMetrics,
    recordLoginAudit,
    getLoginAudit,
    clearDashboardStore,
} from './store.js';
import escapeHtml from '../module/escapeHtml.js';

const __dirname = path.resolve();
const PUBLIC_DIR = path.join(__dirname, './dashboard/public');
const SESSION_COOKIE = 'maktbti_admin_sess';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const OTP_TTL_MS = 5 * 60 * 1000;
const MAX_BODY_BYTES = 1024 * 1024; // 1 MB default
const MAX_UPLOAD_BODY_BYTES = 22 * 1024 * 1024; // 22 MB for base64 media upload (~15 MB file)
const MAX_ZIP_RESTORE_BYTES = 60 * 1024 * 1024; // 60 MB max raw database ZIP restore

const CONTENT_DATASETS = {
    stories: { file: './files/json/stories.json', label: 'القصص الإسلامية', mode: 'objects' },
    hadiths: { file: './files/json/hadiths.json', label: 'الأحاديث الصحيحة', mode: 'objects' },
    daily_missions: { file: './files/json/daily_missions.json', label: 'المهام اليومية', mode: 'objects' },
    gharib_quran: { file: './files/json/gharib_quran.json', label: 'غريب القرآن', mode: 'objects' },
    fiqh_cards: { file: './files/json/fiqh_cards.json', label: 'بطاقات الفقه الميسّر', mode: 'objects' },
    islamic_ethics: { file: './files/json/islamic_ethics.json', label: 'من أخلاق الإسلام', mode: 'objects' },
    daily_sunnahs: { file: './files/json/daily_sunnahs.json', label: 'السنن وصلة الرحم', mode: 'objects' },
    photo: { file: './files/json/photo.json', label: 'روابط الصور الإسلامية', mode: 'strings' },
};

const sessions = new Map(); // token -> { expiresAt, createdAt, ip, userAgent }
let activeOtp = null;
const otpRateLimits = new Map();

function getClientIp(req) {
    const fwd = req.headers['x-forwarded-for'];
    if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
    return req.socket?.remoteAddress || '127.0.0.1';
}

function parseCookies(req) {
    const out = {};
    const header = req.headers.cookie;
    if (!header) return out;
    for (const part of header.split(';')) {
        const idx = part.indexOf('=');
        if (idx === -1) continue;
        out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
    return out;
}

function setSecurityHeaders(res) {
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
}

function sendJson(res, status, data, extraHeaders = {}) {
    setSecurityHeaders(res);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders });
    res.end(JSON.stringify(data));
}

function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
    return new Promise((resolve, reject) => {
        let size = 0;
        const chunks = [];
        req.on('data', (chunk) => {
            size += chunk.length;
            if (size > maxBytes) {
                reject(new Error('PAYLOAD_TOO_LARGE'));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => {
            if (!chunks.length) return resolve({});
            try {
                resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
            } catch {
                reject(new Error('INVALID_JSON'));
            }
        });
        req.on('error', reject);
    });
}

function checkSession(req) {
    const cookies = parseCookies(req);
    const token = cookies[SESSION_COOKIE];
    if (!token) return null;
    const sess = sessions.get(token);
    if (!sess) return null;
    if (Date.now() > sess.expiresAt) {
        sessions.delete(token);
        return null;
    }
    return { token, ...sess };
}

function checkOtpRateLimit(ip) {
    const now = Date.now();
    const windowMs = 15 * 60 * 1000;
    const list = (otpRateLimits.get(ip) || []).filter((t) => now - t < windowMs);
    if (list.length > 0 && now - list[list.length - 1] < 30 * 1000) {
        return { ok: false, error: 'يرجى الانتظار 30 ثانية قبل طلب كود جديد.' };
    }
    if (list.length >= 6) {
        return { ok: false, error: 'تم تجاوز الحد المسموح لطلب الأكواد. حاول بعد 15 دقيقة.' };
    }
    list.push(now);
    otpRateLimits.set(ip, list);
    return { ok: true };
}

function safeCompareOtp(a, b) {
    const bufA = Buffer.from(String(a || ''));
    const bufB = Buffer.from(String(b || ''));
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
}

function readRawBody(req, maxBytes = MAX_ZIP_RESTORE_BYTES) {
    return new Promise((resolve, reject) => {
        let size = 0;
        const chunks = [];
        req.on('data', (chunk) => {
            size += chunk.length;
            if (size > maxBytes) {
                reject(new Error('PAYLOAD_TOO_LARGE'));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => resolve(Buffer.concat(chunks)));
        req.on('error', reject);
    });
}

function buildInlineMarkup(buttons) {
    if (!Array.isArray(buttons) || !buttons.length) return undefined;
    const rows = buttons
        .filter((b) => b?.text && (b?.url || b?.callback_data))
        .slice(0, 8)
        .map((b) => [
            b.url
                ? { text: String(b.text).slice(0, 60), url: String(b.url).trim() }
                : { text: String(b.text).slice(0, 60), callback_data: String(b.callback_data).trim() },
        ]);
    return rows.length ? { inline_keyboard: rows } : undefined;
}

async function resolveBroadcastAudience(target, targetId) {
    if (target === 'single') {
        const cleanId = String(targetId || '').trim();
        if (!/^-?\d+$/.test(cleanId)) return { ok: false, error: 'معرّف المحادثة غير صالح.' };
        return { ok: true, users: [{ id: Number(cleanId) }] };
    }
    const all = await get_database_telegram('all', { maxAgeMs: 60 * 1000 });
    if (['all', 'private', 'supergroup', 'group', 'channel'].includes(target)) {
        return { ok: true, users: target === 'all' ? all : all.filter((u) => u?.type === target) };
    }
    if (target.startsWith('topic:')) {
        const topicKey = target.slice(6);
        return { ok: true, users: all.filter((u) => isSubscribed(u, topicKey)) };
    }
    if (target.startsWith('city:')) {
        const cityKey = target.slice(5);
        return { ok: true, users: all.filter((u) => u?.prayerCity === cityKey) };
    }
    return { ok: false, error: 'فئة الجمهور غير صالحة.' };
}

async function computeDashboardStats() {
    const users = await get_database_telegram('all', { maxAgeMs: 60 * 1000 });
    const counts = {
        total: users.length,
        private: 0,
        supergroup: 0,
        group: 0,
        channel: 0,
        activePost: 0,
        disabledPost: 0,
    };
    const engagement = {
        totalTasbeeh: 0,
        completedKhatmas: 0,
        activeKhatmas: 0,
        totalQuizPoints: 0,
        totalFastingDays: 0,
        totalMissions: 0,
        totalMemorized: 0,
        totalReferrals: 0,
    };
    const cityCounts = {};
    const topicCounts = Object.fromEntries(NOTIFICATION_TOPICS.map((t) => [t.key, 0]));

    for (const u of users) {
        if (u?.type === 'private') counts.private++;
        else if (u?.type === 'supergroup') counts.supergroup++;
        else if (u?.type === 'group') counts.group++;
        else if (u?.type === 'channel') counts.channel++;

        if (u?.evenPost === false || u?.permissions?.canSendMessages === false) {
            counts.disabledPost++;
        } else {
            counts.activePost++;
        }

        if (u?.tasbeeh?.total) engagement.totalTasbeeh += Number(u.tasbeeh.total) || 0;
        if (u?.khatma?.completedKhatmas) engagement.completedKhatmas += Number(u.khatma.completedKhatmas) || 0;
        if (u?.khatma) engagement.activeKhatmas++;
        if (u?.quizStats?.score) engagement.totalQuizPoints += Number(u.quizStats.score) || 0;
        if (u?.fasting?.count) engagement.totalFastingDays += Number(u.fasting.count) || 0;
        if (u?.missions?.completedCount) engagement.totalMissions += Number(u.missions.completedCount) || 0;
        if (u?.memorize?.memorizedCount) engagement.totalMemorized += Number(u.memorize.memorizedCount) || 0;
        if (u?.referrals) engagement.totalReferrals += Number(u.referrals) || 0;

        if (u?.prayerCity) cityCounts[u.prayerCity] = (cityCounts[u.prayerCity] || 0) + 1;

        for (const t of NOTIFICATION_TOPICS) {
            if (isSubscribed(u, t.key)) topicCounts[t.key]++;
        }
    }

    const dailyMetrics = recordDailyMetricSnapshot({
        total: counts.total,
        priv: counts.private,
        supergroup: counts.supergroup,
        channel: counts.channel,
        activePost: counts.activePost,
        tasbeeh: engagement.totalTasbeeh,
        khatmas: engagement.completedKhatmas,
    });

    const topCities = Object.entries(cityCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([city, count]) => ({ city, count }));

    let groupKhatmasCount = 0;
    try {
        const gkPath = path.join(__dirname, './database/_group_khatmas.json');
        if (fs.existsSync(gkPath)) groupKhatmasCount = Object.keys(fs.readJsonSync(gkPath)).length;
    } catch { /* ignore */ }

    const mem = process.memoryUsage();
    const hijri = getHijriParts();

    return {
        counts,
        engagement: { ...engagement, groupKhatmasCount },
        topCities,
        dailyMetrics,
        topics: NOTIFICATION_TOPICS.map((t) => ({
            key: t.key,
            label: t.label,
            subscribers: topicCounts[t.key] || 0,
        })),
        system: {
            rssMb: Number((mem.rss / (1024 * 1024)).toFixed(1)),
            heapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(1)),
            uptimeSec: Math.floor(process.uptime()),
            nodeVersion: process.version,
            platform: os.platform(),
            loadAvg: os.loadavg().map((n) => Number(n.toFixed(2))),
            hijriDate: hijri.hijriFormatted,
            hijriOffset: getGlobalHijriOffset(),
        },
        activeBroadcast: getActiveBroadcast(),
    };
}

async function sendTestPreviewToAdmin(client, adminId, jobKey) {
    if (jobKey === 'time_hadith') {
        const list = fs.readJsonSync(path.join(__dirname, './files/json/hadiths.json'));
        const h = list[Math.floor(Math.random() * list.length)];
        const msg = `<b>🧪 [تجربة] حديث اليوم – ${escapeHtml(h.category)}</b>\n\n${escapeHtml(h.text)}\n\n📚 ${escapeHtml(h.source)}`;
        await client.telegram.sendMessage(adminId, msg, { parse_mode: 'HTML' });
        return 'تم إرسال حديث تجريبي لحسابك على تيليجرام.';
    }
    if (jobKey === 'time_story') {
        const list = fs.readJsonSync(path.join(__dirname, './files/json/stories.json'));
        const s = list[Math.floor(Math.random() * list.length)];
        const msg = `<b>🧪 [تجربة] قصة وعبرة: ${escapeHtml(s.title)}</b>\n\n${escapeHtml(s.body)}\n\n💡 ${escapeHtml(s.lesson)}`;
        await client.telegram.sendMessage(adminId, msg, { parse_mode: 'HTML' });
        return 'تم إرسال قصة تجريبية لحسابك على تيليجرام.';
    }
    if (jobKey === 'time_quote') {
        const res = await axios.get('https://post.walid-fekry.com/post_quotes.php?mode=random', { timeout: 10000 });
        const title = res.data?.post?.[0]?.title?.trim() || 'لا إله إلا الله وحده لا شريك له.';
        await client.telegram.sendMessage(adminId, `<b>🧪 [تجربة اقتباس]</b>\n\n${escapeHtml(title)}\n\n#بوت_مكتبتي | @maktbti_bot`, { parse_mode: 'HTML' });
        return 'تم إرسال اقتباس تجريبي لحسابك.';
    }
    if (jobKey === 'time_fasting_eve') {
        const rem = getTomorrowFastingReminder();
        const msg = rem
            ? `<b>🧪 [تجربة صيام الغد]</b>\n\n${rem.message}`
            : '🧪 [تجربة] غداً ليس من أيام الصيام التطوعي المجدولة (أو يوم نهي/رمضان).';
        await client.telegram.sendMessage(adminId, msg, { parse_mode: 'HTML' });
        return 'تم فحص وإرسال تجربة تذكير الصيام لحسابك.';
    }
    if (jobKey === 'time_daily_series') {
        const list = fs.readJsonSync(path.join(__dirname, './files/json/gharib_quran.json'));
        const g = list[Math.floor(Math.random() * list.length)];
        const msg = `<b>🧪 [تجربة السلسلة اليومية – غريب القرآن]</b>\n\n🔤 <b>${escapeHtml(g.word)}</b>\n${escapeHtml(g.ayah)} [${escapeHtml(g.ref)}]\n\n✅ ${escapeHtml(g.meaning)}`;
        await client.telegram.sendMessage(adminId, msg, { parse_mode: 'HTML' });
        return 'تم إرسال حلقة تجريبية من السلسلة اليومية لحسابك.';
    }
    await client.telegram.sendMessage(adminId, `🧪 <b>اختبار إشعار الداشبورد</b>\nالمهمة: <code>${escapeHtml(jobKey)}</code> — اتصال البوت يعمل بنجاح ✅`, { parse_mode: 'HTML' });
    return 'تم إرسال رسالة اختبار للمهمة إلى حسابك.';
}

async function scanDbHealth(cleanup = false) {
    const dbDir = path.join(__dirname, './database');
    const files = await fs.promises.readdir(dbDir).catch(() => []);
    const chatFiles = files.filter((f) => f.endsWith('.json') && !f.startsWith('_'));

    let totalBytes = 0;
    let corruptCount = 0;
    let removedCorrupt = 0;
    let quizOnlyCount = 0;
    let disabledCount = 0;
    const validChatIds = new Set();

    for (let i = 0; i < chatFiles.length; i += 100) {
        const chunk = chatFiles.slice(i, i + 100);
        await Promise.all(
            chunk.map(async (f) => {
                const full = path.join(dbDir, f);
                try {
                    const st = await fs.promises.stat(full);
                    totalBytes += st.size;
                    const data = JSON.parse(await fs.promises.readFile(full, 'utf8'));
                    const idKey = f.replace(/\.json$/i, '');
                    validChatIds.add(idKey);
                    if (data?.id !== undefined) validChatIds.add(String(data.id));
                    if (data?.quizOnly) quizOnlyCount++;
                    if (data?.evenPost === false) disabledCount++;
                } catch {
                    corruptCount++;
                    if (cleanup) {
                        await fs.promises.unlink(full).catch(() => {});
                        removedCorrupt++;
                    }
                }
            })
        );
    }

    let removedOrphans = 0;
    if (cleanup) {
        const orphanRes = purgeOrphanCommunityData(validChatIds);
        removedOrphans = orphanRes.totalRemoved;
    }

    return {
        totalFiles: chatFiles.length,
        totalSizeMb: Number((totalBytes / (1024 * 1024)).toFixed(2)),
        corruptCount,
        removedCorrupt,
        removedOrphans,
        quizOnlyCount,
        disabledCount,
    };
}

export default function startDashboard(client, config = {}) {
    const host = config?.dashboardHost || '127.0.0.1';
    const port = Number(config?.dashboardPort || 3000);
    const getAdminId = () => {
        const live = loadConfig();
        return Number(live?.BOT_OWNER_ID || config?.BOT_OWNER_ID || DEFAULT_ADMIN_ID);
    };
    const adminId = getAdminId();

    // Scheduled Custom Broadcast Runner (checks every 30s)
    const scheduledBcTimer = setInterval(async () => {
        try {
            const dueItems = claimDueScheduledBroadcasts(Date.now());
            for (const item of dueItems) {
                const resolved = await resolveBroadcastAudience(item.target, item.targetId);
                if (!resolved.ok || !resolved.users.length) continue;
                startDashboardBroadcast(client, config, {
                    users: resolved.users,
                    label: `scheduled_${item.type}_${item.target}`,
                    type: item.type,
                    text: item.text,
                    media: item.media?.startsWith('http') ? { url: item.media } : item.media,
                    caption: item.caption,
                    buttons: item.buttons,
                });
            }
        } catch (err) {
            console.error('❌ Scheduled custom broadcast error:', err?.message || err);
        }
    }, 30 * 1000);
    if (typeof scheduledBcTimer.unref === 'function') scheduledBcTimer.unref();

    const server = http.createServer(async (req, res) => {
        try {
            const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
            const pathname = urlObj.pathname;
            const method = req.method || 'GET';

            // --- Static PWA Assets (Manifest, Service Worker, Icons) ---
            if (method === 'GET' && pathname === '/manifest.webmanifest') {
                const p = path.join(PUBLIC_DIR, 'manifest.webmanifest');
                if (!fs.existsSync(p)) return sendJson(res, 404, { ok: false, error: 'Not Found' });
                setSecurityHeaders(res);
                res.writeHead(200, { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'no-cache' });
                return res.end(fs.readFileSync(p, 'utf8'));
            }
            if (method === 'GET' && pathname === '/sw.js') {
                const p = path.join(PUBLIC_DIR, 'sw.js');
                if (!fs.existsSync(p)) return sendJson(res, 404, { ok: false, error: 'Not Found' });
                setSecurityHeaders(res);
                res.writeHead(200, {
                    'Content-Type': 'application/javascript; charset=utf-8',
                    'Cache-Control': 'no-cache',
                    'Service-Worker-Allowed': '/',
                });
                return res.end(fs.readFileSync(p, 'utf8'));
            }
            if (method === 'GET' && pathname === '/icon.svg') {
                const p = path.join(PUBLIC_DIR, 'icon.svg');
                if (!fs.existsSync(p)) return sendJson(res, 404, { ok: false, error: 'Not Found' });
                res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' });
                return res.end(fs.readFileSync(p));
            }
            if (method === 'GET' && (pathname === '/icon-512.png' || pathname === '/apple-touch-icon.png')) {
                const p = path.join(__dirname, './logo.png');
                if (!fs.existsSync(p)) return sendJson(res, 404, { ok: false, error: 'Not Found' });
                res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
                return res.end(fs.readFileSync(p));
            }

            // --- Static Frontend (SPA fallback for /, /index.html, /index.php) ---
            if (method === 'GET' && !pathname.startsWith('/api/')) {
                const htmlPath = path.join(PUBLIC_DIR, 'index.html');
                if (!fs.existsSync(htmlPath)) {
                    res.writeHead(404);
                    return res.end('Dashboard UI not found');
                }
                setSecurityHeaders(res);
                res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
                return res.end(fs.readFileSync(htmlPath, 'utf8'));
            }

            // --- Public Auth Endpoints ---
            if (method === 'GET' && pathname === '/api/auth/me') {
                const sess = checkSession(req);
                return sendJson(res, 200, {
                    authenticated: Boolean(sess),
                    botUsername: client?.botInfo?.username || 'maktbti_bot',
                });
            }

            if (method === 'POST' && pathname === '/api/auth/request-otp') {
                const ip = getClientIp(req);
                const rl = checkOtpRateLimit(ip);
                if (!rl.ok) return sendJson(res, 429, { ok: false, error: rl.error });

                const code = String(crypto.randomInt(100000, 1000000));
                activeOtp = { code, expiresAt: Date.now() + OTP_TTL_MS, attempts: 0, requestedAt: Date.now() };

                await client.telegram.sendMessage(
                    getAdminId(),
                    `🔐 <b>كود الدخول إلى لوحة تحكم بوت مكتبتي</b>\n\n` +
                        `الكود: <code>${code}</code>\n` +
                        `⏳ صالح لمدة 5 دقائق فقط.\n` +
                        `🌐 IP: <code>${escapeHtml(ip)}</code>\n\n` +
                        `<i>إذا لم تطلب هذا الكود فتجاهل هذه الرسالة.</i>`,
                    { parse_mode: 'HTML' }
                );

                return sendJson(res, 200, { ok: true, message: 'تم إرسال كود التحقق إلى حسابك على تيليجرام.' });
            }

            if (method === 'POST' && pathname === '/api/auth/verify-otp') {
                const body = await readJsonBody(req);
                const submitted = String(body?.code || '').trim();
                if (!activeOtp || Date.now() > activeOtp.expiresAt) {
                    activeOtp = null;
                    return sendJson(res, 400, { ok: false, error: 'انتهت صلاحية الكود، اطلب كوداً جديداً.' });
                }
                activeOtp.attempts += 1;
                if (activeOtp.attempts > 5) {
                    activeOtp = null;
                    return sendJson(res, 429, { ok: false, error: 'تم تجاوز عدد المحاولات، اطلب كوداً جديداً.' });
                }
                if (!safeCompareOtp(submitted, activeOtp.code)) {
                    return sendJson(res, 401, { ok: false, error: 'الكود غير صحيح.' });
                }

                activeOtp = null;
                const token = crypto.randomBytes(32).toString('hex');
                const ip = getClientIp(req);
                const userAgent = String(req.headers['user-agent'] || '').slice(0, 140);
                if (sessions.size > 50) sessions.clear();
                sessions.set(token, {
                    createdAt: Date.now(),
                    expiresAt: Date.now() + SESSION_TTL_MS,
                    ip,
                    userAgent,
                });

                recordLoginAudit({ ip, userAgent });
                // Send security notification to admin on Telegram
                client.telegram.sendMessage(
                    adminId,
                    `🛡️ <b>تنبيه أمان: تسجيل دخول جديد للداشبورد</b>\n🌐 IP: <code>${escapeHtml(ip)}</code>\n🖥️ الجهاز: <code>${escapeHtml(userAgent.slice(0, 80))}</code>`,
                    { parse_mode: 'HTML' }
                ).catch(() => {});

                const isHttps = req.headers['x-forwarded-proto'] === 'https';
                const cookieParts = [
                    `${SESSION_COOKIE}=${token}`,
                    'HttpOnly',
                    'SameSite=Strict',
                    'Path=/',
                    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
                ];
                if (isHttps) cookieParts.push('Secure');

                return sendJson(res, 200, { ok: true }, { 'Set-Cookie': cookieParts.join('; ') });
            }

            if (method === 'POST' && pathname === '/api/auth/logout') {
                const sess = checkSession(req);
                if (sess) sessions.delete(sess.token);
                return sendJson(
                    res,
                    200,
                    { ok: true },
                    { 'Set-Cookie': `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0` }
                );
            }

            // --- Protected API Gate ---
            let currentSession = null;
            if (pathname.startsWith('/api/')) {
                currentSession = checkSession(req);
                if (!currentSession) return sendJson(res, 401, { ok: false, error: 'غير مصرح بالدخول' });
            }

            // --- Stats & Daily Growth (#4) ---
            if (method === 'GET' && pathname === '/api/stats') {
                const stats = await computeDashboardStats();
                return sendJson(res, 200, { ok: true, ...stats });
            }

            // --- Users Explorer ---
            if (method === 'GET' && pathname === '/api/users') {
                const q = (urlObj.searchParams.get('q') || '').trim().toLowerCase();
                const typeFilter = urlObj.searchParams.get('type') || 'all';
                const page = Math.max(1, Number(urlObj.searchParams.get('page') || 1));
                const limit = Math.min(100, Math.max(10, Number(urlObj.searchParams.get('limit') || 25)));

                const all = await get_database_telegram('all', { maxAgeMs: 60 * 1000 });
                let filtered = typeFilter === 'all' ? all : all.filter((u) => u?.type === typeFilter);
                if (q) {
                    filtered = filtered.filter((u) => {
                        const hay = `${u?.id || ''} ${u?.name || ''} ${u?.username || ''} ${u?.prayerCity || ''}`.toLowerCase();
                        return hay.includes(q);
                    });
                }

                const total = filtered.length;
                const totalPages = Math.max(1, Math.ceil(total / limit));
                const slice = filtered.slice((page - 1) * limit, page * limit).map((u) => ({
                    id: u.id,
                    name: u.name || '-',
                    username: u.username || '',
                    type: u.type || 'private',
                    evenPost: u.evenPost !== false,
                    blocked: isBlockedUser(u.id),
                    prayerCity: u.prayerCity || '',
                    tasbeeh: u?.tasbeeh?.total || 0,
                    quizScore: u?.quizStats?.score || 0,
                    khatmaStep: u?.khatma?.currentStep || 0,
                    fastingCount: u?.fasting?.count || 0,
                }));

                return sendJson(res, 200, { ok: true, total, page, totalPages, items: slice });
            }

            const userMatch = pathname.match(/^\/api\/users\/(-?\d+)$/);
            if (method === 'GET' && userMatch) {
                const record = readChatRecord(userMatch[1]);
                if (!record) return sendJson(res, 404, { ok: false, error: 'السجل غير موجود' });
                return sendJson(res, 200, { ok: true, user: record });
            }

            const userActionMatch = pathname.match(/^\/api\/users\/(-?\d+)\/action$/);
            if (method === 'POST' && userActionMatch) {
                const chatId = userActionMatch[1];
                const body = await readJsonBody(req);
                if (body.action === 'toggle_post') {
                    let nextState = true;
                    const updated = updateChatRecord(chatId, (d) => {
                        d.evenPost = d.evenPost === false ? true : false;
                        nextState = d.evenPost;
                    });
                    if (!updated) return sendJson(res, 404, { ok: false, error: 'السجل غير موجود' });
                    return sendJson(res, 200, { ok: true, evenPost: nextState });
                }
                if (body.action === 'delete') {
                    return sendJson(res, 200, { ok: true, removed: removeDeadChat(chatId) });
                }
                if (body.action === 'block') {
                    const r = blockUser(chatId, body.reason || 'حظر من قائمة المستخدمين', adminId);
                    if (r.ok) removeDeadChat(chatId);
                    return sendJson(res, r.ok ? 200 : 400, r);
                }
                if (body.action === 'message') {
                    const text = String(body.text || '').trim();
                    if (!text) return sendJson(res, 400, { ok: false, error: 'الرسالة فارغة' });
                    await client.telegram.sendMessage(chatId, text, { parse_mode: 'HTML' });
                    return sendJson(res, 200, { ok: true, message: 'تم إرسال الرسالة بنجاح.' });
                }
                return sendJson(res, 400, { ok: false, error: 'إجراء غير معروف' });
            }

            // --- Broadcast Studio + Upload (#3) + Preview (#6) ---
            if (method === 'GET' && pathname === '/api/broadcast/stream') {
                setSecurityHeaders(res);
                res.writeHead(200, {
                    'Content-Type': 'text/event-stream; charset=utf-8',
                    'Cache-Control': 'no-cache, no-transform',
                    Connection: 'keep-alive',
                    'X-Accel-Buffering': 'no',
                });
                const unsubscribe = subscribeBroadcastSSE(res);
                const ping = setInterval(() => {
                    try { res.write(': ping\n\n'); } catch { /* ignore */ }
                }, 20000);
                req.on('close', () => {
                    clearInterval(ping);
                    unsubscribe();
                });
                return;
            }

            if (method === 'GET' && pathname === '/api/broadcast/history') {
                return sendJson(res, 200, { ok: true, active: getActiveBroadcast(), history: getBroadcastHistory() });
            }

            if (method === 'POST' && pathname === '/api/broadcast/upload') {
                const body = await readJsonBody(req, MAX_UPLOAD_BODY_BYTES);
                const type = body.type;
                const filename = String(body.filename || 'media').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64);
                const dataUrl = String(body.dataUrl || '');
                const commaIdx = dataUrl.indexOf(',');
                const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
                if (!b64) return sendJson(res, 400, { ok: false, error: 'لم يتم استلام الملف.' });

                const buffer = Buffer.from(b64, 'base64');
                const methodMap = { photo: 'sendPhoto', video: 'sendVideo', audio: 'sendAudio', document: 'sendDocument' };
                const tgMethod = methodMap[type];
                if (!tgMethod) return sendJson(res, 400, { ok: false, error: 'نوع ميديا غير مدعوم.' });

                const sent = await client.telegram[tgMethod](adminId, { source: buffer, filename }, {
                    caption: '📤 [رفع من الداشبورد للحصول على file_id]',
                });
                let file_id = null;
                if (type === 'photo') file_id = sent?.photo?.[sent.photo.length - 1]?.file_id;
                else if (type === 'video') file_id = sent?.video?.file_id;
                else if (type === 'audio') file_id = sent?.audio?.file_id;
                else if (type === 'document') file_id = sent?.document?.file_id;

                if (!file_id) return sendJson(res, 500, { ok: false, error: 'لم يتم استخراج file_id من تيليجرام.' });
                return sendJson(res, 200, { ok: true, file_id });
            }

            if (method === 'POST' && pathname === '/api/broadcast/preview') {
                const body = await readJsonBody(req);
                const type = body.type || 'text';
                const text = String(body.text || '').trim();
                const media = String(body.media || '').trim();
                const caption = String(body.caption || '').trim();
                const replyMarkup = buildInlineMarkup(body.buttons);

                if (type === 'text') {
                    if (!text) return sendJson(res, 400, { ok: false, error: 'يرجى كتابة نص الرسالة.' });
                    const extra = { parse_mode: 'HTML', disable_web_page_preview: true };
                    if (replyMarkup) extra.reply_markup = replyMarkup;
                    await client.telegram.sendMessage(adminId, text, extra);
                } else {
                    if (!media) return sendJson(res, 400, { ok: false, error: 'يرجى إدخال رابط الميديا أو file_id.' });
                    const methodMap = { photo: 'sendPhoto', video: 'sendVideo', audio: 'sendAudio', document: 'sendDocument' };
                    const tgMethod = methodMap[type];
                    if (!tgMethod) return sendJson(res, 400, { ok: false, error: 'نوع غير مدعوم' });
                    const extra = { parse_mode: 'HTML' };
                    if (caption) extra.caption = caption;
                    if (replyMarkup) extra.reply_markup = replyMarkup;
                    await client.telegram[tgMethod](adminId, media.startsWith('http') ? { url: media } : media, extra);
                }
                return sendJson(res, 200, { ok: true, message: 'تم إرسال معاينة حقيقية إلى حسابك على تيليجرام ✅' });
            }

            if (method === 'POST' && pathname === '/api/broadcast') {
                const body = await readJsonBody(req);
                const type = body.type || 'text';
                const target = body.target || 'all';
                const text = String(body.text || '').trim();
                const media = String(body.media || '').trim();
                const caption = String(body.caption || '').trim();
                const buttons = Array.isArray(body.buttons) ? body.buttons : [];

                if (type === 'text' && !text) return sendJson(res, 400, { ok: false, error: 'يرجى كتابة نص الرسالة.' });
                if (type !== 'text' && !media) return sendJson(res, 400, { ok: false, error: 'يرجى إدخال رابط الميديا أو file_id.' });

                const resolved = await resolveBroadcastAudience(target, body.targetId);
                if (!resolved.ok) return sendJson(res, 400, resolved);

                const job = startDashboardBroadcast(client, config, {
                    users: resolved.users,
                    label: `dashboard_${type}_${target}`,
                    type,
                    text,
                    media: media.startsWith('http') ? { url: media } : media,
                    caption,
                    buttons,
                });
                return sendJson(res, 200, { ok: true, job });
            }

            const bcCtrl = pathname.match(/^\/api\/broadcast\/(pause|resume|cancel)$/);
            if (method === 'POST' && bcCtrl) {
                return sendJson(res, 200, controlActiveBroadcast(bcCtrl[1]));
            }

            // --- Scheduled Custom Broadcasts (#1) ---
            if (method === 'GET' && pathname === '/api/scheduled-broadcasts') {
                return sendJson(res, 200, { ok: true, items: getScheduledBroadcasts() });
            }
            if (method === 'POST' && pathname === '/api/scheduled-broadcasts') {
                const body = await readJsonBody(req);
                const r = addScheduledBroadcast(body);
                return sendJson(res, r.ok ? 200 : 400, r);
            }
            const schedBcDel = pathname.match(/^\/api\/scheduled-broadcasts\/([a-f0-9]+)$/);
            if (method === 'DELETE' && schedBcDel) {
                return sendJson(res, 200, deleteScheduledBroadcast(schedBcDel[1]));
            }

            // --- Broadcast Templates (#2) ---
            if (method === 'GET' && pathname === '/api/templates') {
                return sendJson(res, 200, { ok: true, templates: getTemplates() });
            }
            if (method === 'POST' && pathname === '/api/templates') {
                const body = await readJsonBody(req);
                const r = addTemplate(body);
                return sendJson(res, r.ok ? 200 : 400, r);
            }
            const tplDel = pathname.match(/^\/api\/templates\/([a-f0-9]+)$/);
            if (method === 'DELETE' && tplDel) {
                return sendJson(res, 200, deleteTemplate(tplDel[1]));
            }

            // --- Scheduler & Hijri Control ---
            if (method === 'GET' && pathname === '/api/scheduler') {
                return sendJson(res, 200, { ok: true, ...getSchedulerSnapshot() });
            }
            if (method === 'POST' && pathname === '/api/scheduler/update') {
                const body = await readJsonBody(req);
                if (body.hijriOffset !== undefined) {
                    const ok = setGlobalHijriOffset(Number(body.hijriOffset));
                    if (!ok) return sendJson(res, 400, { ok: false, error: 'قيمة الإزاحة يجب أن تكون بين -2 و +2' });
                    return sendJson(res, 200, { ok: true, ...getSchedulerSnapshot() });
                }
                const result = setSchedulerOverride(body.key, { enabled: body.enabled, time: body.time });
                return sendJson(res, result.ok ? 200 : 400, result);
            }
            if (method === 'POST' && pathname === '/api/scheduler/test') {
                const body = await readJsonBody(req);
                const msg = await sendTestPreviewToAdmin(client, adminId, String(body.key || 'test'));
                return sendJson(res, 200, { ok: true, message: msg });
            }

            // --- Community Manager (#7: Group Khatmas & Sadaqah Links) ---
            if (method === 'GET' && pathname === '/api/community') {
                const gkPath = path.join(__dirname, './database/_group_khatmas.json');
                const sdqPath = path.join(__dirname, './database/_sadaqah_links.json');
                const gkRaw = fs.existsSync(gkPath) ? fs.readJsonSync(gkPath) : {};
                const sdqRaw = fs.existsSync(sdqPath) ? fs.readJsonSync(sdqPath) : {};

                const khatmas = Object.values(gkRaw).map((k) => {
                    const parts = Object.values(k.parts || {});
                    return {
                        code: k.code,
                        title: k.title,
                        ownerName: k.ownerName,
                        createdAt: k.createdAt,
                        doneCount: parts.filter((p) => p.status === 'done').length,
                        reservedCount: parts.filter((p) => p.status === 'reserved').length,
                    };
                }).reverse();

                const sadaqah = Object.values(sdqRaw)
                    .sort((a, b) => (b.dhikrCount || 0) - (a.dhikrCount || 0));

                return sendJson(res, 200, { ok: true, khatmas, sadaqah });
            }

            const commDel = pathname.match(/^\/api\/community\/(khatma|sadaqah)\/([a-f0-9]+)$/);
            if (method === 'DELETE' && commDel) {
                const file = commDel[1] === 'khatma' ? './database/_group_khatmas.json' : './database/_sadaqah_links.json';
                const full = path.join(__dirname, file);
                if (fs.existsSync(full)) {
                    const data = fs.readJsonSync(full);
                    delete data[commDel[2]];
                    fs.writeJsonSync(full, data, { spaces: '\t' });
                }
                return sendJson(res, 200, { ok: true });
            }

            // --- User Blocklist (#8) ---
            if (method === 'GET' && pathname === '/api/blocklist') {
                return sendJson(res, 200, { ok: true, list: getBlocklist() });
            }
            if (method === 'POST' && pathname === '/api/blocklist') {
                const body = await readJsonBody(req);
                const r = blockUser(body.id, body.reason, adminId);
                if (r.ok) removeDeadChat(body.id);
                return sendJson(res, r.ok ? 200 : 400, r);
            }
            const blkDel = pathname.match(/^\/api\/blocklist\/(-?\d+)$/);
            if (method === 'DELETE' && blkDel) {
                return sendJson(res, 200, unblockUser(blkDel[1]));
            }

            // --- Maintenance: Health, Cleanup, Full Database ZIP Download & Restore ---
            if (method === 'GET' && pathname === '/api/maintenance/health') {
                const health = await scanDbHealth(false);
                return sendJson(res, 200, { ok: true, health });
            }
            if (method === 'POST' && pathname === '/api/maintenance/cleanup') {
                const health = await scanDbHealth(true);
                invalidateDatabaseCache();
                return sendJson(res, 200, {
                    ok: true,
                    health,
                    message: `تم الفحص والتنظيف (حُذف ${health.removedCorrupt} ملف تالف و${health.removedOrphans} سجل مجتمعي غير مرتبط).`,
                });
            }
            if (method === 'POST' && pathname === '/api/maintenance/clear-dashboard') {
                clearLogs();
                const { clearedFiles } = clearDashboardStore();
                return sendJson(res, 200, {
                    ok: true,
                    clearedFiles,
                    message: '✅ تم تنظيف جميع بيانات الداشبورد (اللوج، سجل البث، سجل الدخول، إحصائيات النمو، القوالب والبث المجدول) بنجاح.',
                });
            }
            if (method === 'GET' && pathname === '/api/maintenance/backup-db') {
                const dbDir = path.join(__dirname, './database');
                const names = (await fs.promises.readdir(dbDir).catch(() => []))
                    .filter((f) => f.endsWith('.json'));
                const zipEntries = [];
                for (let i = 0; i < names.length; i += 150) {
                    const chunk = names.slice(i, i + 150);
                    const loaded = await Promise.all(
                        chunk.map(async (name) => {
                            try {
                                const data = await fs.promises.readFile(path.join(dbDir, name));
                                return { name, data };
                            } catch {
                                return null;
                            }
                        })
                    );
                    for (const item of loaded) {
                        if (item) zipEntries.push(item);
                    }
                }
                const zipBuf = createZipBuffer(zipEntries);
                const dateStr = new Date().toISOString().slice(0, 10);
                setSecurityHeaders(res);
                res.writeHead(200, {
                    'Content-Type': 'application/zip',
                    'Content-Disposition': `attachment; filename="maktbti-database-${dateStr}.zip"`,
                    'Content-Length': zipBuf.length,
                });
                return res.end(zipBuf);
            }
            if (method === 'POST' && pathname === '/api/maintenance/restore-db') {
                const rawZip = await readRawBody(req, MAX_ZIP_RESTORE_BYTES);
                const entries = extractZipBuffer(rawZip);
                const dbDir = path.join(__dirname, './database');
                await fs.ensureDir(dbDir);

                // Strictly allow only flat valid chat IDs (-100123.json / 12345.json) or internal _state.json files
                const SAFE_DB_FILE_RE = /^(-?\d+|_[a-z0-9_]+)\.json$/i;
                let restored = 0;
                let skipped = 0;

                for (let i = 0; i < entries.length; i += 100) {
                    const chunk = entries.slice(i, i + 100);
                    await Promise.all(
                        chunk.map(async (entry) => {
                            const normalized = entry.name.replace(/\\/g, '/');
                            if (normalized.includes('..')) { skipped++; return; }
                            const baseName = path.posix.basename(normalized);
                            if (!SAFE_DB_FILE_RE.test(baseName)) { skipped++; return; }
                            try {
                                JSON.parse(entry.data.toString('utf8'));
                                await fs.promises.writeFile(path.join(dbDir, baseName), entry.data);
                                restored++;
                            } catch {
                                skipped++;
                            }
                        })
                    );
                }

                invalidateDatabaseCache();
                return sendJson(res, 200, {
                    ok: true,
                    restored,
                    skipped,
                    message: `تمت استعادة ${restored.toLocaleString('en-US')} ملف قاعدة بيانات بنجاح${skipped ? ` (تم تخطي ${skipped})` : ''}!`,
                });
            }

            // --- Bot & Dashboard Settings (.maktbti-settings.json) ---
            if (method === 'GET' && pathname === '/api/settings') {
                return sendJson(res, 200, { ok: true, settings: getSanitizedConfig() });
            }
            if (method === 'POST' && pathname === '/api/settings') {
                const body = await readJsonBody(req);
                const prev = loadConfig();
                const patch = {};
                let requiresRestart = false;

                if (typeof body.token_telegram === 'string' && body.token_telegram.trim()) {
                    const nextToken = body.token_telegram.trim();
                    if (!isValidBotToken(nextToken)) {
                        return sendJson(res, 400, { ok: false, error: 'صيغة مفتاح البوت (Token) غير صالحة' });
                    }
                    try {
                        const check = await axios.get(`https://api.telegram.org/bot${nextToken}/getMe`, { timeout: 10000 });
                        if (!check.data?.ok) {
                            return sendJson(res, 400, { ok: false, error: 'مفتاح البوت غير صحيح أو مرفوض من تليجرام' });
                        }
                        patch.token_telegram = nextToken;
                        patch.botInfo = check.data.result;
                        if (nextToken !== prev.token_telegram) requiresRestart = true;
                    } catch (err) {
                        const desc = err?.response?.data?.description || err?.message || 'فشل التحقق من مفتاح البوت';
                        return sendJson(res, 400, { ok: false, error: `تعذر التحقق من التوكن: ${desc}` });
                    }
                }

                if (body.BOT_OWNER_USERNAME !== undefined) {
                    patch.BOT_OWNER_USERNAME = String(body.BOT_OWNER_USERNAME || '').trim().replace(/^@+/, '');
                }
                if (body.BOT_OWNER_ID !== undefined && String(body.BOT_OWNER_ID).trim() !== '') {
                    const idStr = String(body.BOT_OWNER_ID).trim();
                    if (!/^\d+$/.test(idStr)) {
                        return sendJson(res, 400, { ok: false, error: 'معرّف الأدمن الرقمي يجب أن يحتوي على أرقام فقط' });
                    }
                    patch.BOT_OWNER_ID = Number(idStr);
                }
                if (body.executablePath !== undefined) {
                    patch.executablePath = String(body.executablePath || '').trim();
                }
                if (body.dashboardEnabled !== undefined) {
                    patch.dashboardEnabled = Boolean(body.dashboardEnabled);
                    if (patch.dashboardEnabled !== (prev.dashboardEnabled !== false)) requiresRestart = true;
                }
                if (body.dashboardHost !== undefined && String(body.dashboardHost).trim()) {
                    const nextHost = String(body.dashboardHost).trim();
                    patch.dashboardHost = nextHost;
                    if (nextHost !== (prev.dashboardHost || '127.0.0.1')) requiresRestart = true;
                }
                if (body.dashboardPort !== undefined && String(body.dashboardPort).trim() !== '') {
                    const nextPort = Number(body.dashboardPort);
                    if (!Number.isFinite(nextPort) || nextPort < 1 || nextPort > 65535) {
                        return sendJson(res, 400, { ok: false, error: 'رقم البورت يجب أن يكون بين 1 و 65535' });
                    }
                    patch.dashboardPort = nextPort;
                    if (nextPort !== Number(prev.dashboardPort || 3000)) requiresRestart = true;
                }

                saveConfig(patch);
                return sendJson(res, 200, {
                    ok: true,
                    settings: getSanitizedConfig(),
                    requiresRestart,
                    message: requiresRestart
                        ? '✅ تم حفظ الإعدادات بنجاح. ملاحظة: تغييرات التوكن أو البورت/اللوحة تتطلب إعادة تشغيل البوت (pm2 restart).'
                        : '✅ تم حفظ الإعدادات وتطبيقها فوراً بنجاح!',
                });
            }

            // --- Security & Login Audit (#10) ---
            if (method === 'GET' && pathname === '/api/security/sessions') {
                const now = Date.now();
                const activeSessions = [];
                for (const [tok, s] of sessions.entries()) {
                    if (s.expiresAt > now) {
                        activeSessions.push({
                            isCurrent: tok === currentSession.token,
                            ip: s.ip,
                            userAgent: s.userAgent || '',
                            createdAt: new Date(s.createdAt).toISOString(),
                            expiresAt: new Date(s.expiresAt).toISOString(),
                        });
                    }
                }
                return sendJson(res, 200, { ok: true, activeSessions, loginAudit: getLoginAudit() });
            }

            if (method === 'POST' && pathname === '/api/security/revoke-others') {
                let revoked = 0;
                for (const tok of [...sessions.keys()]) {
                    if (tok !== currentSession.token) {
                        sessions.delete(tok);
                        revoked++;
                    }
                }
                return sendJson(res, 200, { ok: true, revoked, message: `تم إنهاء ${revoked} جلسة أخرى بنجاح.` });
            }

            // --- Content CMS ---
            if (method === 'GET' && pathname === '/api/content') {
                const list = Object.entries(CONTENT_DATASETS).map(([key, def]) => {
                    let count = 0;
                    try { count = fs.readJsonSync(path.join(__dirname, def.file)).length; } catch { /* ignore */ }
                    return { key, label: def.label, mode: def.mode, count };
                });
                return sendJson(res, 200, { ok: true, datasets: list });
            }

            const contentMatch = pathname.match(/^\/api\/content\/([a-z_]+)$/);
            if (method === 'GET' && contentMatch) {
                const def = CONTENT_DATASETS[contentMatch[1]];
                if (!def) return sendJson(res, 404, { ok: false, error: 'قسم غير موجود' });
                const q = (urlObj.searchParams.get('q') || '').trim().toLowerCase();
                const page = Math.max(1, Number(urlObj.searchParams.get('page') || 1));
                const limit = 20;

                const data = fs.readJsonSync(path.join(__dirname, def.file));
                const indexed = data.map((item, idx) =>
                    def.mode === 'strings' ? { id: idx + 1, value: item } : { ...item, _idx: idx }
                );
                const filtered = q
                    ? indexed.filter((item) => JSON.stringify(item).toLowerCase().includes(q))
                    : indexed;
                const total = filtered.length;
                const totalPages = Math.max(1, Math.ceil(total / limit));
                return sendJson(res, 200, {
                    ok: true,
                    dataset: contentMatch[1],
                    mode: def.mode,
                    total,
                    page,
                    totalPages,
                    items: filtered.slice((page - 1) * limit, page * limit),
                });
            }

            const contentAddMatch = pathname.match(/^\/api\/content\/([a-z_]+)\/add$/);
            if (method === 'POST' && contentAddMatch) {
                const def = CONTENT_DATASETS[contentAddMatch[1]];
                if (!def) return sendJson(res, 404, { ok: false, error: 'قسم غير موجود' });
                const body = await readJsonBody(req);
                const fullPath = path.join(__dirname, def.file);
                const data = fs.readJsonSync(fullPath);
                fs.copyFileSync(fullPath, `${fullPath}.bak`);

                if (def.mode === 'strings') {
                    const val = String(body.value || '').trim();
                    if (!val) return sendJson(res, 400, { ok: false, error: 'القيمة فارغة' });
                    data.push(val);
                } else {
                    const item = body.item;
                    if (!item || typeof item !== 'object') return sendJson(res, 400, { ok: false, error: 'بيانات العنصر غير صالحة' });
                    const maxId = data.reduce((m, x) => Math.max(m, Number(x?.id) || 0), 0);
                    data.push({ id: maxId + 1, ...item });
                }

                fs.writeJsonSync(fullPath, data, { spaces: 2 });
                return sendJson(res, 200, { ok: true, total: data.length, message: 'تمت الإضافة وحفظ نسخة احتياطية (.bak) بنجاح.' });
            }

            const contentDelMatch = pathname.match(/^\/api\/content\/([a-z_]+)\/(\d+)$/);
            if (method === 'DELETE' && contentDelMatch) {
                const def = CONTENT_DATASETS[contentDelMatch[1]];
                if (!def) return sendJson(res, 404, { ok: false, error: 'قسم غير موجود' });
                const targetId = Number(contentDelMatch[2]);
                const fullPath = path.join(__dirname, def.file);
                const data = fs.readJsonSync(fullPath);
                fs.copyFileSync(fullPath, `${fullPath}.bak`);

                const nextData = def.mode === 'strings'
                    ? data.filter((_, idx) => idx + 1 !== targetId)
                    : data.filter((x) => Number(x?.id) !== targetId);
                if (nextData.length === data.length) return sendJson(res, 404, { ok: false, error: 'العنصر غير موجود' });
                fs.writeJsonSync(fullPath, nextData, { spaces: 2 });
                return sendJson(res, 200, { ok: true, total: nextData.length });
            }

            // --- Live Redacted Logs ---
            if (method === 'GET' && pathname === '/api/logs') {
                return sendJson(res, 200, { ok: true, logs: getRecentLogs(120) });
            }

            return sendJson(res, 404, { ok: false, error: 'Not Found' });
        } catch (err) {
            if (err?.message === 'PAYLOAD_TOO_LARGE') return sendJson(res, 413, { ok: false, error: 'حجم الملف/الطلب أكبر من الحد المسموح' });
            if (err?.message === 'INVALID_JSON') return sendJson(res, 400, { ok: false, error: 'بيانات JSON غير صالحة' });
            console.error('❌ Dashboard API error:', err?.message || err);
            return sendJson(res, 500, { ok: false, error: 'حدث خطأ داخلي في الخادم' });
        }
    });

    server.on('close', () => clearInterval(scheduledBcTimer));
    server.listen(port, host, () => {
        console.log(`🖥️ Dashboard ready on http://${host}:${port} (bind for bot.walid-fekry.com)`);
    });

    return server;
}
