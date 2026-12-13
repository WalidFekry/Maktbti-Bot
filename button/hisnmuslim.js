import { saveChatFromCtx } from '../module/database_telegram.js';

export default async (client) => {
    client.action("hisnmuslim", async (ctx) => {
        await saveChatFromCtx(ctx, client);
        await ctx.scene.enter('hisnmuslim');
    });
};