import { saveChatFromCtx } from '../module/database_telegram.js';

export default async (client) => {
    client.action("quran", async (ctx) => {
        await saveChatFromCtx(ctx, client);
        await ctx.scene.enter('quran');
    });
};