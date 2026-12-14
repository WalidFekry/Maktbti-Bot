import { sendInfoMessage } from '../button/info.js';

export default async function infoCommand(client, Markup) {
    client.command('info', async (ctx) => {
        await sendInfoMessage(ctx, client, Markup);
    });
}
