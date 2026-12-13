import { saveChatFromCtx } from './database_telegram.js';

export default async function EventTextChannel(client) {
    client.on('channel_post', async (ctx) => {
        await saveChatFromCtx(ctx, client);
    });
}
