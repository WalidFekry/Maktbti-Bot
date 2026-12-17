import fs from 'fs-extra';
import path from 'path';
import os from 'node:os';

const __dirname = path.resolve();
export const SETTINGS_PATH = path.join(__dirname, './.maktbti-settings.json');
const TOKEN_REGEX = /^\d+:[A-Za-z0-9_-]{20,}$/;

let cachedConfig = null;
const configChangeListeners = new Set();

export function onConfigChanged(fn) {
    if (typeof fn === 'function') configChangeListeners.add(fn);
}

export function isValidBotToken(token) {
    return typeof token === 'string' && TOKEN_REGEX.test(token.trim());
}

/**
 * Loads bot settings from .maktbti-settings.json (cached in memory).
 * Never throws if the file does not exist yet (e.g. before first-run setup).
 * @returns {object}
 */
export function loadConfig() {
    if (cachedConfig) return cachedConfig;
    try {
        if (fs.existsSync(SETTINGS_PATH)) {
            const raw = fs.readJsonSync(SETTINGS_PATH);
            if (raw && typeof raw === 'object') {
                cachedConfig = raw;
                return cachedConfig;
            }
        }
    } catch (err) {
        console.warn('⚠️ Failed to read .maktbti-settings.json:', err.message);
    }
    return {};
}

export function hasValidConfig() {
    const cfg = loadConfig();
    return isValidBotToken(cfg?.token_telegram);
}

/**
 * Merges and persists settings into .maktbti-settings.json and notifies listeners.
 * @param {object} patch
 * @returns {object} Updated config object.
 */
export function saveConfig(patch = {}) {
    const current = loadConfig();
    const next = { ...current, ...patch };

    if (typeof next.token_telegram === 'string') {
        next.token_telegram = next.token_telegram.trim();
    }
    if (typeof next.BOT_OWNER_USERNAME === 'string') {
        next.BOT_OWNER_USERNAME = next.BOT_OWNER_USERNAME.trim().replace(/^@+/, '');
    }
    if (next.BOT_OWNER_ID !== undefined && next.BOT_OWNER_ID !== '' && next.BOT_OWNER_ID !== null) {
        const parsed = Number(next.BOT_OWNER_ID);
        if (Number.isFinite(parsed) && parsed > 0) next.BOT_OWNER_ID = parsed;
    }
    if (typeof next.executablePath === 'string') {
        next.executablePath = next.executablePath.trim();
        if (!next.executablePath) delete next.executablePath;
    }
    if (next.dashboardPort !== undefined) {
        const p = Number(next.dashboardPort);
        next.dashboardPort = Number.isFinite(p) && p >= 1 && p <= 65535 ? p : 3000;
    }
    if (typeof next.dashboardHost === 'string') {
        next.dashboardHost = next.dashboardHost.trim() || '127.0.0.1';
    }
    if (next.dashboardEnabled === undefined) {
        next.dashboardEnabled = true;
    }

    fs.writeJsonSync(SETTINGS_PATH, next, { spaces: '\t' });
    try {
        if (process.platform !== 'win32') {
            fs.chmodSync(SETTINGS_PATH, 0o600);
        }
    } catch {
        // ignore chmod errors on unsupported filesystems
    }

    cachedConfig = next;
    for (const fn of configChangeListeners) {
        try {
            fn(next, patch);
        } catch {
            // ignore listener error
        }
    }
    return next;
}

export function maskToken(token) {
    if (!token || typeof token !== 'string') return '';
    const t = token.trim();
    const parts = t.split(':');
    if (parts.length !== 2) return '••••••••';
    const secret = parts[1];
    const tail = secret.length > 6 ? secret.slice(-4) : '';
    return `${parts[0]}:••••••••••••${tail}`;
}

export function detectChromePaths() {
    const candidates =
        process.platform === 'win32'
            ? [
                  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
                  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
                  path.join(os.homedir(), 'AppData\\Local\\Google\\Chrome\\Application\\chrome.exe'),
                  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
              ]
            : [
                  '/usr/bin/chromium-browser',
                  '/usr/bin/chromium',
                  '/usr/bin/google-chrome',
                  '/usr/bin/google-chrome-stable',
                  '/snap/bin/chromium',
                  '/usr/local/bin/chromium',
                  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
              ];

    return candidates.filter((p) => {
        try {
            return fs.existsSync(p);
        } catch {
            return false;
        }
    });
}

export function getSanitizedConfig() {
    const cfg = loadConfig();
    const execPath = cfg.executablePath || '';
    return {
        hasToken: isValidBotToken(cfg.token_telegram),
        tokenMasked: maskToken(cfg.token_telegram),
        BOT_OWNER_ID: cfg.BOT_OWNER_ID || '',
        BOT_OWNER_USERNAME: cfg.BOT_OWNER_USERNAME || '',
        executablePath: execPath,
        chromeExists: execPath ? fs.existsSync(execPath) : false,
        dashboardEnabled: cfg.dashboardEnabled !== false,
        dashboardHost: cfg.dashboardHost || '127.0.0.1',
        dashboardPort: Number(cfg.dashboardPort || 3000),
        platform: process.platform,
        detectedChromePaths: detectChromePaths(),
    };
}
