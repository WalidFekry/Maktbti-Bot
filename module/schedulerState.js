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
    return { cursors: {}, sentSeasons: {} };
}

function saveState(state) {
    try {
        fs.ensureDirSync(path.dirname(STATE_PATH));
        fs.writeJsonSync(STATE_PATH, state, { spaces: '\t' });
    } catch (err) {
        console.warn('Failed to persist scheduler state:', err.message);
    }
}

/**
 * Returns the next sequential index for a content list (wrapping around without repeating until full cycle).
 * @param {string} key - Cursor name (e.g. 'photo', 'hadith', 'story').
 * @param {number} length - Total number of items in the dataset.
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
 * Checks whether a seasonal campaign key (e.g. '1448-9-1') has already been sent, and marks it sent if not.
 * @param {string} seasonKey
 * @returns {boolean} True if not sent yet (caller should proceed), false if already sent.
 */
export function claimSeasonKey(seasonKey) {
    const state = loadState();
    state.sentSeasons = state.sentSeasons || {};
    if (state.sentSeasons[seasonKey]) return false;
    state.sentSeasons[seasonKey] = new Date().toISOString();
    // Keep last 100 seasonal keys
    const keys = Object.keys(state.sentSeasons);
    if (keys.length > 100) {
        delete state.sentSeasons[keys[0]];
    }
    saveState(state);
    return true;
}
