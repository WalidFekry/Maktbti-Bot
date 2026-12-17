import http from 'node:http';
import crypto from 'node:crypto';
import os from 'node:os';
import fs from 'fs-extra';
import path from 'path';
import axios from 'axios';
import { DEFAULT_ADMIN_ID } from '../module/auth.js';
import get_database_telegram from '../module/get_database_telegram.js';
import { removeDeadChat } from '../module/database_telegram.js';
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
import { getRecentLogs } from '../module/logBuffer.js';
import { getTomorrowFastingReminder, getHijriParts } from '../module/smartCalendar.js';
import escapeHtml from '../module/escapeHtml.js';

const __dirname = path.resolve();
const PUBLIC_DIR = path.join(__dirname, './dashboard/public');
const SESSION_COOKIE = 'maktbti_admin_sess';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const OTP_TTL_MS = 5 * 60 * 1000;
const MAX_BODY_BYTES = 1024 * 1024; // 1 MB

// Whitelisted content datasets editable from the Dashboard Content CMS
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

const sessions = new Map(); // token -> { expiresAt, createdAt, ip }
let activeOtp = null; // { code, expiresAt, attempts, requestedAt }
const otpRateLimits = new Map(); // ip -> number[]

function getClientIp(req) {
    const fwd = req.headers['x-forwarded-for'];
    if (typeof fwd === 'string' && fwd.trim()) {
        return fwd.split(',')[0].trim();
    }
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

function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        let size = 0;
        const chunks = [];
        req.on('data', (chunk) => {
            size += chunk.length;
            if (size > MAX_BODY_BYTES) {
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

        if (u?.prayerCity) {
            cityCounts[u.prayerCity] = (cityCounts[u.prayerCity] || 0) + 1;
        }

        for (const t of NOTIFICATION_TOPICS) {
            if (isSubscribed(u, t.key)) topicCounts[t.key]++;
        }
    }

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

/**
 * Starts the integrated Maktbti Admin Dashboard HTTP server.
 * @param {import('telegraf').Telegraf} client
 * @param {object} config
 * @returns {http.Server}
 */
export default function startDashboard(client, config = {}) {
    const host = config?.dashboardHost || '127.0.0.1';
    const port = Number(config?.dashboardPort || 3000);
    const adminId = config?.BOT_OWNER_ID ? Number(config.BOT_OWNER_ID) : DEFAULT_ADMIN_ID;

    const server = http.createServer(async (req, res) => {
        try {
            const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
            const pathname = urlObj.pathname;
            const method = req.method || 'GET';

            // --- Static Frontend (handles /, /index.html, /index.php from Apache DirectoryIndex, and SPA routes) ---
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
                activeOtp = {
                    code,
                    expiresAt: Date.now() + OTP_TTL_MS,
                    attempts: 0,
                    requestedAt: Date.now(),
                };

                await client.telegram.sendMessage(
                    adminId,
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
                if (sessions.size > 50) sessions.clear();
                sessions.set(token, {
                    createdAt: Date.now(),
                    expiresAt: Date.now() + SESSION_TTL_MS,
                    ip: getClientIp(req),
                });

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

            // --- All Other /api/* Routes Require Authentication ---
            if (pathname.startsWith('/api/')) {
                const sess = checkSession(req);
                if (!sess) return sendJson(res, 401, { ok: false, error: 'غير مصرح بالدخول' });
            }

            // --- Stats ---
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
                    const removed = removeDeadChat(chatId);
                    return sendJson(res, 200, { ok: true, removed });
                }
                if (body.action === 'message') {
                    const text = String(body.text || '').trim();
                    if (!text) return sendJson(res, 400, { ok: false, error: 'الرسالة فارغة' });
                    await client.telegram.sendMessage(chatId, text, { parse_mode: 'HTML' });
                    return sendJson(res, 200, { ok: true, message: 'تم إرسال الرسالة بنجاح.' });
                }
                return sendJson(res, 400, { ok: false, error: 'إجراء غير معروف' });
            }

            // --- Broadcast Studio ---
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
                return sendJson(res, 200, {
                    ok: true,
                    active: getActiveBroadcast(),
                    history: getBroadcastHistory(),
                });
            }

            if (method === 'POST' && pathname === '/api/broadcast') {
                const body = await readJsonBody(req);
                const type = body.type || 'text';
                const target = body.target || 'all';
                const text = String(body.text || '').trim();
                const media = String(body.media || '').trim();
                const caption = String(body.caption || '').trim();
                const buttons = Array.isArray(body.buttons) ? body.buttons : [];

                if (type === 'text' && !text) {
                    return sendJson(res, 400, { ok: false, error: 'يرجى كتابة نص الرسالة.' });
                }
                if (type !== 'text' && !media) {
                    return sendJson(res, 400, { ok: false, error: 'يرجى إدخال رابط الميديا أو file_id.' });
                }

                let users = [];
                if (target === 'single') {
                    const targetId = String(body.targetId || '').trim();
                    if (!/^-?\d+$/.test(targetId)) {
                        return sendJson(res, 400, { ok: false, error: 'معرّف المحادثة غير صالح.' });
                    }
                    users = [{ id: Number(targetId) }];
                } else {
                    const all = await get_database_telegram('all', { maxAgeMs: 60 * 1000 });
                    if (['all', 'private', 'supergroup', 'group', 'channel'].includes(target)) {
                        users = target === 'all' ? all : all.filter((u) => u?.type === target);
                    } else if (target.startsWith('topic:')) {
                        const topicKey = target.slice(6);
                        users = all.filter((u) => isSubscribed(u, topicKey));
                    } else if (target.startsWith('city:')) {
                        const cityKey = target.slice(5);
                        users = all.filter((u) => u?.prayerCity === cityKey);
                    } else {
                        return sendJson(res, 400, { ok: false, error: 'فئة الجمهور غير صالحة.' });
                    }
                }

                const job = startDashboardBroadcast(client, config, {
                    users,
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
                const result = setSchedulerOverride(body.key, {
                    enabled: body.enabled,
                    time: body.time,
                });
                return sendJson(res, result.ok ? 200 : 400, result);
            }

            if (method === 'POST' && pathname === '/api/scheduler/test') {
                const body = await readJsonBody(req);
                const msg = await sendTestPreviewToAdmin(client, adminId, String(body.key || 'test'));
                return sendJson(res, 200, { ok: true, message: msg });
            }

            // --- Content CMS ---
            if (method === 'GET' && pathname === '/api/content') {
                const list = Object.entries(CONTENT_DATASETS).map(([key, def]) => {
                    const full = path.join(__dirname, def.file);
                    let count = 0;
                    try {
                        count = fs.readJsonSync(full).length;
                    } catch { /* ignore */ }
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
                const items = filtered.slice((page - 1) * limit, page * limit);
                return sendJson(res, 200, { ok: true, dataset: contentMatch[1], mode: def.mode, total, page, totalPages, items });
            }

            const contentAddMatch = pathname.match(/^\/api\/content\/([a-z_]+)\/add$/);
            if (method === 'POST' && contentAddMatch) {
                const def = CONTENT_DATASETS[contentAddMatch[1]];
                if (!def) return sendJson(res, 404, { ok: false, error: 'قسم غير موجود' });
                const body = await readJsonBody(req);
                const fullPath = path.join(__dirname, def.file);
                const data = fs.readJsonSync(fullPath);

                // Auto-backup before modifying dataset
                fs.copyFileSync(fullPath, `${fullPath}.bak`);

                if (def.mode === 'strings') {
                    const val = String(body.value || '').trim();
                    if (!val) return sendJson(res, 400, { ok: false, error: 'القيمة فارغة' });
                    data.push(val);
                } else {
                    const item = body.item;
                    if (!item || typeof item !== 'object') {
                        return sendJson(res, 400, { ok: false, error: 'بيانات العنصر غير صالحة' });
                    }
                    const maxId = data.reduce((m, x) => Math.max(m, Number(x?.id) || 0), 0);
                    data.push({ id: maxId + 1, ...item });
                }

                fs.writeJsonSync(fullPath, data, { spaces: 2 });
                return sendJson(res, 200, { ok: true, total: data.length, message: 'تمت الإضافة وحفظ نسخة احتياطية (.bak) بنجاح. أعد تشغيل البوت لتحميلها في الذاكرة.' });
            }

            const contentDelMatch = pathname.match(/^\/api\/content\/([a-z_]+)\/(\d+)$/);
            if (method === 'DELETE' && contentDelMatch) {
                const def = CONTENT_DATASETS[contentDelMatch[1]];
                if (!def) return sendJson(res, 404, { ok: false, error: 'قسم غير موجود' });
                const targetId = Number(contentDelMatch[2]);
                const fullPath = path.join(__dirname, def.file);
                const data = fs.readJsonSync(fullPath);
                fs.copyFileSync(fullPath, `${fullPath}.bak`);

                let nextData;
                if (def.mode === 'strings') {
                    nextData = data.filter((_, idx) => idx + 1 !== targetId);
                } else {
                    nextData = data.filter((x) => Number(x?.id) !== targetId);
                }
                if (nextData.length === data.length) {
                    return sendJson(res, 404, { ok: false, error: 'العنصر غير موجود' });
                }
                fs.writeJsonSync(fullPath, nextData, { spaces: 2 });
                return sendJson(res, 200, { ok: true, total: nextData.length });
            }

            // --- Live Redacted Logs ---
            if (method === 'GET' && pathname === '/api/logs') {
                return sendJson(res, 200, { ok: true, logs: getRecentLogs(120) });
            }

            return sendJson(res, 404, { ok: false, error: 'Not Found' });
        } catch (err) {
            if (err?.message === 'PAYLOAD_TOO_LARGE') {
                return sendJson(res, 413, { ok: false, error: 'حجم الطلب كبير جداً' });
            }
            if (err?.message === 'INVALID_JSON') {
                return sendJson(res, 400, { ok: false, error: 'بيانات JSON غير صالحة' });
            }
            console.error('❌ Dashboard API error:', err?.message || err);
            return sendJson(res, 500, { ok: false, error: 'حدث خطأ داخلي في الخادم' });
        }
    });

    server.listen(port, host, () => {
        console.log(`🖥️ Dashboard ready on http://${host}:${port} (bind for bot.walid-fekry.com)`);
    });

    return server;
}
