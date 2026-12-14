import fs from 'fs-extra';
import path from 'path';

const __dirname = path.resolve();
const STATE_PATH = path.join(__dirname, './database/_scheduler_state.json');

function loadState() {
    try {
        if (fs.existsSync(STATE_PATH)) {
            return fs.readJsonSync(STATE_PATH);
        }
    } catch {
        // ignore corrupt state
    }
    return { cursors: {}, sentSeasons: {}, hijriOffset: 0 };
}

function saveState(state) {
    try {
        fs.ensureDirSync(path.dirname(STATE_PATH));
        fs.writeJsonSync(STATE_PATH, state, { spaces: '\t' });
    } catch (err) {
        console.warn('Failed to persist scheduler state:', err.message);
    }
}

export function getGlobalHijriOffset() {
    const state = loadState();
    const val = Number(state.hijriOffset);
    return Number.isInteger(val) && val >= -2 && val <= 2 ? val : 0;
}

export function setGlobalHijriOffset(offset) {
    const num = Number(offset);
    if (!Number.isInteger(num) || num < -2 || num > 2) return false;
    const state = loadState();
    state.hijriOffset = num;
    saveState(state);
    return true;
}

/**
 * Returns the next sequential index for a content list (wrapping around without repeating until full cycle).
 * @param {string} key
 * @param {number} length
 * @returns {number}
 */
export function nextRotatedIndex(key, length) {
    if (!length || length <= 0) return 0;
    const state = loadState();
    state.cursors = state.cursors || {};
    const current = Number.isInteger(state.cursors[key]) ? state.cursors[key] : 0;
    const idx = current % length;
    state.cursors[key] = (idx + 1) % length;
    saveState(state);
    return idx;
}

/**
 * Checks whether a seasonal/event key has already been sent, and marks it sent if not.
 * @param {string} seasonKey
 * @returns {boolean}
 */
export function claimSeasonKey(seasonKey) {
    const state = loadState();
    state.sentSeasons = state.sentSeasons || {};
    if (state.sentSeasons[seasonKey]) return false;
    state.sentSeasons[seasonKey] = new Date().toISOString();
    const keys = Object.keys(state.sentSeasons);
    if (keys.length > 250) {
        for (const k of keys.slice(0, keys.length - 250)) {
            delete state.sentSeasons[k];
        }
    }
    saveState(state);
    return true;
}
