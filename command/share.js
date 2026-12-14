import { sendShareMessage } from '../button/share.js';

export default async function shareCommand(client, Markup) {
    client.command('share', async (ctx) => {
        await sendShareMessage(ctx, client, Markup);
    });
}
