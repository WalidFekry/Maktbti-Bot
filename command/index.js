import share from './share.js';
import start from './start.js';
import info from './info.js';
import database from './database.js';

export default async function command(client, Markup, config) {
    try {
        await start(client, Markup);
        await share(client, Markup);
        await info(client, Markup);
        await database(client, config);
    } catch (error) {
        console.log(error);
    }
}