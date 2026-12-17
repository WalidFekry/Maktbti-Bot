import fs from 'fs-extra';
import path from 'path';
import { DEFAULT_ADMIN_ID } from './auth.js';

const BLOCKLIST_PATH = path.join(path.resolve(), './database/_blocklist.json');
let blockedMap = new Map(); // idStr -> { id, reason, blockedAt }

function loadBlocklist() {
    try {
        if (fs.existsSync(BLOCKLIST_PATH)) {
            const arr = fs.readJsonSync(BLOCKLIST_PATH);
            if (Array.isArray(arr)) {
                blockedMap = new Map(arr.map((item) => [String(item.id), item]));
            }
        }
    } catch {
        blockedMap = new Map();
    }
}

function saveBlocklist() {
    try {
        fs.ensureDirSync(path.dirname(BLOCKLIST_PATH));
        fs.writeJsonSync(BLOCKLIST_PATH, [...blockedMap.values()], { spaces: '\t' });
    } catch (err) {
        console.warn('Failed to save blocklist:', err.message);
    }
}

loadBlocklist();

export function isBlockedUser(userId) {
    if (userId === undefined || userId === null) return false;
    return blockedMap.has(String(userId));
}

export function blockUser(userId, reason = '', adminId = DEFAULT_ADMIN_ID) {
    const idStr = String(userId || '').trim();
    if (!/^-?\d+$/.test(idStr)) return { ok: false, error: 'معرّف غير صالح' };
    if (idStr === String(adminId) || idStr === String(DEFAULT_ADMIN_ID)) {
        return { ok: false, error: 'لا يمكن حظر مالك البوت' };
    }
    blockedMap.set(idStr, {
        id: Number(idStr),
        reason: String(reason || '').trim().slice(0, 140),
        blockedAt: new Date().toISOString(),
    });
    saveBlocklist();
    return { ok: true, list: getBlocklist() };
}

export function unblockUser(userId) {
    const idStr = String(userId || '').trim();
    const deleted = blockedMap.delete(idStr);
    if (deleted) saveBlocklist();
    return { ok: true, deleted, list: getBlocklist() };
}

export function getBlocklist() {
    return [...blockedMap.values()].sort((a, b) => (b.blockedAt || '').localeCompare(a.blockedAt || ''));
}
