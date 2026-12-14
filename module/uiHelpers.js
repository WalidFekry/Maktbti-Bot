/**
 * Shared date, streak, progress bar, and Telegram UI helpers.
 */

export function getTodayStr(date = new Date()) {
    return date.toISOString().slice(0, 10);
}

export function getYesterdayStr(date = new Date()) {
    const y = new Date(date.getTime() - 24 * 60 * 60 * 1000);
    return y.toISOString().slice(0, 10);
}

/**
 * Returns ISO week identifier e.g. "2026-W50" for weekly challenges & digests.
 * @param {Date} [date]
 * @returns {string}
 */
export function getWeekKey(date = new Date()) {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/**
 * Computes an accurate consecutive-day streak.
 * - Same day: preserves current streak
 * - Yesterday: increments streak
 * - Older or null: resets to 1
 */
export function computeNextStreak(lastDate, currentStreak = 0, todayStr = getTodayStr()) {
    if (lastDate === todayStr) return Math.max(1, currentStreak || 1);
    if (lastDate === getYesterdayStr()) return (currentStreak || 0) + 1;
    return 1;
}

export function buildProgressBar(current, total, width = 10) {
    if (!total || total <= 0) return `${'░'.repeat(width)} 0%`;
    const pct = Math.min(100, Math.round((current / total) * 100));
    const filled = Math.round((pct / 100) * width);
    return `${'█'.repeat(filled)}${'░'.repeat(width - filled)} ${pct}%`;
}

export async function safeEditOrReply(ctx, text, keyboard, extra = {}) {
    const opts = {
        parse_mode: 'HTML',
        reply_markup: keyboard?.reply_markup ?? keyboard,
        ...extra,
    };
    try {
        await ctx.editMessageText(text, opts);
    } catch {
        await ctx.reply(text, opts);
    }
}
