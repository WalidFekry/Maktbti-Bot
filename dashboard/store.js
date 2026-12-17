import fs from 'fs-extra';
import path from 'path';
import crypto from 'node:crypto';

const __dirname = path.resolve();
const TEMPLATES_PATH = path.join(__dirname, './database/_broadcast_templates.json');
const SCHEDULED_BC_PATH = path.join(__dirname, './database/_scheduled_broadcasts.json');
const METRICS_PATH = path.join(__dirname, './database/_daily_metrics.json');
const LOGIN_AUDIT_PATH = path.join(__dirname, './database/_login_audit.json');

function readList(filePath) {
    try {
        if (fs.existsSync(filePath)) {
            const d = fs.readJsonSync(filePath);
            if (Array.isArray(d)) return d;
        }
    } catch { /* ignore */ }
    return [];
}

function writeList(filePath, list) {
    try {
        fs.ensureDirSync(path.dirname(filePath));
        fs.writeJsonSync(filePath, list, { spaces: '\t' });
    } catch (err) {
        console.warn(`Failed to save ${path.basename(filePath)}:`, err.message);
    }
}

// --- 1. Broadcast Templates ---
export function getTemplates() {
    return readList(TEMPLATES_PATH);
}

export function addTemplate({ name, type, text, media, caption, buttons }) {
    const cleanName = String(name || '').trim().slice(0, 80);
    if (!cleanName) return { ok: false, error: 'يرجى إدخال اسم للقالب' };
    const list = readList(TEMPLATES_PATH);
    const entry = {
        id: crypto.randomBytes(4).toString('hex'),
        name: cleanName,
        type: type || 'text',
        text: String(text || ''),
        media: String(media || ''),
        caption: String(caption || ''),
        buttons: Array.isArray(buttons) ? buttons.slice(0, 8) : [],
        createdAt: new Date().toISOString(),
    };
    list.unshift(entry);
    writeList(TEMPLATES_PATH, list.slice(0, 50));
    return { ok: true, template: entry, templates: list.slice(0, 50) };
}

export function deleteTemplate(id) {
    const list = readList(TEMPLATES_PATH).filter((t) => t.id !== id);
    writeList(TEMPLATES_PATH, list);
    return { ok: true, templates: list };
}

// --- 2. Scheduled Custom Broadcasts ---
export function getScheduledBroadcasts() {
    return readList(SCHEDULED_BC_PATH);
}

export function addScheduledBroadcast({ runAt, type, target, targetId, text, media, caption, buttons }) {
    const ts = Date.parse(runAt);
    if (!Number.isFinite(ts) || ts < Date.now() - 60000) {
        return { ok: false, error: 'يرجى اختيار تاريخ ووقت مستقبلي صالح.' };
    }
    const list = readList(SCHEDULED_BC_PATH);
    const entry = {
        id: crypto.randomBytes(4).toString('hex'),
        runAt: new Date(ts).toISOString(),
        type: type || 'text',
        target: target || 'all',
        targetId: String(targetId || ''),
        text: String(text || ''),
        media: String(media || ''),
        caption: String(caption || ''),
        buttons: Array.isArray(buttons) ? buttons.slice(0, 8) : [],
        status: 'pending',
        createdAt: new Date().toISOString(),
    };
    list.push(entry);
    list.sort((a, b) => a.runAt.localeCompare(b.runAt));
    writeList(SCHEDULED_BC_PATH, list.slice(-100));
    return { ok: true, item: entry, items: list };
}

export function deleteScheduledBroadcast(id) {
    const list = readList(SCHEDULED_BC_PATH).filter((x) => x.id !== id);
    writeList(SCHEDULED_BC_PATH, list);
    return { ok: true, items: list };
}

export function claimDueScheduledBroadcasts(nowMs = Date.now()) {
    const list = readList(SCHEDULED_BC_PATH);
    const due = [];
    let changed = false;
    for (const item of list) {
        if (item.status === 'pending' && Date.parse(item.runAt) <= nowMs) {
            item.status = 'dispatched';
            item.dispatchedAt = new Date(nowMs).toISOString();
            due.push(item);
            changed = true;
        }
    }
    if (changed) writeList(SCHEDULED_BC_PATH, list.slice(-100));
    return due;
}

// --- 3. Daily Growth Metrics ---
export function recordDailyMetricSnapshot({ total, priv, supergroup, channel, activePost, tasbeeh, khatmas }) {
    const today = new Date().toISOString().slice(0, 10);
    const list = readList(METRICS_PATH);
    const entry = {
        date: today,
        total,
        private: priv,
        supergroup,
        channel,
        activePost,
        tasbeeh,
        khatmas,
    };
    const idx = list.findIndex((m) => m.date === today);
    if (idx >= 0) list[idx] = entry;
    else list.push(entry);
    const trimmed = list.slice(-60);
    writeList(METRICS_PATH, trimmed);
    return trimmed;
}

export function getDailyMetrics() {
    return readList(METRICS_PATH);
}

// --- 4. Login Audit Trail ---
export function recordLoginAudit({ ip, userAgent }) {
    const list = readList(LOGIN_AUDIT_PATH);
    list.unshift({
        time: new Date().toISOString(),
        ip: String(ip || ''),
        userAgent: String(userAgent || '').slice(0, 140),
    });
    const trimmed = list.slice(0, 50);
    writeList(LOGIN_AUDIT_PATH, trimmed);
    return trimmed;
}

export function getLoginAudit() {
    return readList(LOGIN_AUDIT_PATH);
}

// --- 5. Clear All Dashboard-Only Stored Data ---
export function clearDashboardStore() {
    const broadcastHistoryPath = path.join(__dirname, './database/_broadcast_history.json');
    const targets = [
        TEMPLATES_PATH,
        SCHEDULED_BC_PATH,
        METRICS_PATH,
        LOGIN_AUDIT_PATH,
        broadcastHistoryPath,
    ];
    let clearedFiles = 0;
    for (const filePath of targets) {
        try {
            if (fs.existsSync(filePath)) {
                fs.writeJsonSync(filePath, [], { spaces: '\t' });
                clearedFiles++;
            }
        } catch {
            // ignore
        }
    }
    return { clearedFiles };
}
