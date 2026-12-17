import error_handling from './error_handling.js';
import { loadConfig, saveConfig } from './configStore.js';

let cachedBotInfo = null;

export default async function getBotPermissions(client, chatId, type) {
    // في المحادثات الخاصة البوت يملك دائماً صلاحية الإرسال دون الحاجة لاستدعاء getChatMember عبر الشبكة
    if (type === 'private') {
        return {
            canStatus: 'member',
            canSendMessages: true,
            candDeleteMessages: false,
            candRestrict_Members: false,
            candEditMessages: false,
        };
    }

    if (!cachedBotInfo) {
        const config = loadConfig();
        if (config?.botInfo?.id) {
            cachedBotInfo = config.botInfo;
        } else if (client?.botInfo?.id) {
            cachedBotInfo = client.botInfo;
        } else if (client?.telegram) {
            cachedBotInfo = await client.telegram.getMe();
            saveConfig({ botInfo: cachedBotInfo });
        }
    }

    const botMember = await client?.telegram?.getChatMember(chatId, cachedBotInfo?.id).catch(async (error) => {
        await error_handling(error, client);
        return null;
    });

    const canStatus = botMember?.status;
    let canSendMessages = false;
    if (botMember && canStatus !== 'left' && canStatus !== 'kicked') {
        if (type === 'channel') {
            canSendMessages = canStatus === 'administrator' && Boolean(botMember?.can_post_messages);
        } else {
            canSendMessages = botMember?.can_send_messages !== false;
        }
    }

    return {
        canStatus,
        canSendMessages,
        candDeleteMessages: Boolean(botMember?.can_delete_messages),
        candRestrict_Members: Boolean(botMember?.can_restrict_members),
        candEditMessages: Boolean(botMember?.can_edit_messages),
    };
}
