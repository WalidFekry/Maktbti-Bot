/**
 * Delays execution for the specified number of milliseconds.
 * @param {number} ms
 * @returns {Promise<void>}
 */
export function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

export const DEAD_CHAT_ERROR_PATTERNS = [
    'bot was blocked',
    'user is deactivated',
    "bot can't initiate conversation with a user",
    'USER_BOT_TO_BOT_DISABLED',
    'user is a bot',
    'chat not found',
    'bot was kicked',
    'need administrator rights',
    'not enough rights',
    'have no rights to send',
    'CHAT_WRITE_FORBIDDEN',
    'CHAT_RESTRICTED',
    'CHAT_SEND_PLAIN_FORBIDDEN',
    'CHAT_SEND_MEDIA_FORBIDDEN',
    'TOPIC_CLOSED',
    'TOPIC_DELETED',
    'bot is not a member',
    'channel direct messages topic',
    'group chat was upgraded to a supergroup',
    'PEER_ID_INVALID',
];

/**
 * Returns true if the Telegram error description indicates a permanently unreachable/unwritable chat.
 * @param {string} [desc]
 * @returns {boolean}
 */
export function isDeadChatError(desc = '') {
    if (!desc) return false;
    return DEAD_CHAT_ERROR_PATTERNS.some((pattern) => desc.includes(pattern));
}

/**
 * Creates a sequential broadcast queue to prevent concurrent broadcast runs.
 * @returns {(label: string, fn: () => Promise<void>) => Promise<void>}
 */
export function createBroadcastQueue() {
    let isBroadcasting = false;
    const queue = [];

    async function safeBroadcast(label, fn) {
        if (isBroadcasting) {
            console.log(`🕒 Waiting in queue: ${label}`);
            queue.push({ label, fn });
            return;
        }

        isBroadcasting = true;
        console.log(`🚀 Starting: ${label}`);

        try {
            await fn();
        } catch (err) {
            console.error(`❌ Error in ${label}`, err);
        }

        isBroadcasting = false;

        if (queue.length > 0) {
            const next = queue.shift();
            console.log(`➡️ Next: ${next.label}`);
            await safeBroadcast(next.label, next.fn);
        }
    }

    return safeBroadcast;
}
