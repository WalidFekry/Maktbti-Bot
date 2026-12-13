import { saveChatFromCtx } from '../module/database_telegram.js';

export default async function zakatButton(client) {
    client.action('zakat', async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        await saveChatFromCtx(ctx, client);
        await ctx.scene.enter('zakat');
    });
}
