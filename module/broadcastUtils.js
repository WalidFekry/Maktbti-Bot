/**
 * Delays execution for the specified number of milliseconds.
 * @param {number} ms
 * @returns {Promise<void>}
 */
export function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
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
