import get_database_telegram from '../module/get_database_telegram.js';
import { isBotOwner } from '../module/auth.js';

function chunkArray(array, chunkSize) {
    const chunks = [];
    for (let i = 0; i < array.length; i += chunkSize) {
        chunks.push(array.slice(i, i + chunkSize));
    }
    return chunks;
}

export default async function database(client, config) {
    function registerDbCommand(commandName, type, header) {
        client.command(commandName, async (ctx) => {
            if (!isBotOwner(ctx, config)) return;

            const users = await get_database_telegram(type);
            const chunks = users.length <= 30 ? [users] : chunkArray(users, 30);

            for (const chunk of chunks) {
                let message = `${header}:\n\n`;
                for (const user of chunk) {
                    const { id, username, name } = user;
                    message += `User ID: ${id}, ${username ? `Username: @${username}` : `name: ${name}`}\n`;
                }
                await ctx.reply(message);
            }
        });
    }

    registerDbCommand('db_p', 'private', 'قائمة المستخدمين');
    registerDbCommand('db_g', 'group', 'قائمة القروبات');
    registerDbCommand('db_sg', 'supergroup', 'قائمة القروبات الفائقة');
    registerDbCommand('db_ch', 'channel', 'قائمة القنوات');
}
