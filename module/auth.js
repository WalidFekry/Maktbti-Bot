export const DEFAULT_ADMIN_ID = 351688450;

/**
 * Verifies whether the incoming Telegram context belongs to the bot owner/admin.
 * Uses stable numeric Telegram user ID first, with fallback to configured BOT_OWNER_USERNAME.
 * @param {object} ctx - Telegraf context.
 * @param {object} [config] - Bot config object.
 * @returns {boolean}
 */
export function isBotOwner(ctx, config = {}) {
    const fromId = ctx?.from?.id ?? ctx?.message?.from?.id;
    const configuredId = config?.BOT_OWNER_ID ? Number(config.BOT_OWNER_ID) : DEFAULT_ADMIN_ID;

    if (fromId !== undefined && Number(fromId) === configuredId) {
        return true;
    }

    const ownerUsername = config?.BOT_OWNER_USERNAME?.toLowerCase();
    const senderUsername = (ctx?.from?.username ?? ctx?.message?.from?.username)?.toLowerCase();
    return Boolean(ownerUsername && senderUsername && senderUsername === ownerUsername);
}
