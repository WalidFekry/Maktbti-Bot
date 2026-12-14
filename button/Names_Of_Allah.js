import fs from 'fs-extra';
import path from 'path';
import { saveChatFromCtx } from '../module/database_telegram.js';
import convertHTMLandCSSToImage from '../module/convertHTMLandCSSToImage.js';
import escapeHtml from '../module/escapeHtml.js';
import getPuppeteerLaunchOptions from '../module/puppeteerConfig.js';
import { safeEditOrReply } from '../module/uiHelpers.js';

const __dirname = path.resolve();
const config = fs.readJSONSync(path.join(__dirname, './config.json'));
export const Names_Of_Allah = fs.readJsonSync(path.join(__dirname, './files/json/Names_Of_Allah.json'));

export function buildNameDevotionText(item, idx) {
    const cleanName = (item.name || '').trim();
    const vocative = cleanName.replace(/^ال/, '').replace(/^اَل/, '');
    return (
        `<b>🌿 ولله الأسماء الحسنى (${idx + 1}/${Names_Of_Allah.length})</b>\n` +
        `<b>🏷️ الاسم:</b> ${escapeHtml(cleanName)}\n\n` +
        `📖 <b>المعنى:</b>\n${escapeHtml(item.text)}\n\n` +
        `💡 <b>كيف نعبد الله بهذا الاسم؟</b>\n` +
        `استحضر أثر اسم الله «${escapeHtml(cleanName)}» في قلبك وسلوكك اليوم، وعلّق رجاءك به وحده.\n\n` +
        `🤲 <b>دعاء بهذا الاسم:</b>\n` +
        `«يا ${escapeHtml(vocative)}، ارزقنا كمال الإيمان بك، وأصلح لنا شأننا كله ولا تكلنا إلى أنفسنا طرفة عين.»`
    );
}

export default async (client, Markup) => {
    const but_1 = [
        Markup.button.callback('🔄 اسم آخر (صورة)', 'Names_Of_Allah'),
        Markup.button.callback('📖 سلسلة الأسماء والدعاء بها', 'name_study_0'),
    ];
    const but_2 = [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')];
    const button = Markup.inlineKeyboard([but_1, but_2]);
    const puppeteerConfig = getPuppeteerLaunchOptions(config?.executablePath);

    client.action("Names_Of_Allah", async (ctx) => {
        const random = Names_Of_Allah[Math.floor(Math.random() * Names_Of_Allah.length)];
        let message = `<b>الإسم: ${random.name}</b>\n\n`;
        message += `المعنى: ${random.text}\n\n`;
        await saveChatFromCtx(ctx, client);

        const result = await convertHTMLandCSSToImage({
            htmlCode: `<!DOCTYPE html>
            <html lang="en">
            
            <head>
                <meta charset="UTF-8">
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
            </head>
            
            <body>
            
                <div id="main-container">
            
                    <div id="container">
                        <h1 id="name">
                        ${random.name}
                        </h1>
                    
                        <p id="description">
                        ${random.text}
                        </p>
                
                      
                    </div>
            
                </div>
            
                <div id="username">
                    ${escapeHtml(ctx?.chat?.username ? `@${ctx?.chat?.username}` : ctx?.chat?.first_name ? ctx?.chat?.first_name : ctx?.chat?.last_name ? ctx?.chat?.last_name : ctx?.chat?.title)}
                </div>
            
                <div id="bot">
                    تم النشر بواسطة بوت مكتبتي : maktbti_bot@
                </div>
            
            </body>
            
            </html>`,
            cssCode: `@import url('https://fonts.googleapis.com/css2?family=Cairo:wght@1000&family=Vazirmatn&display=swap');
            @import url('https://fonts.googleapis.com/css2?family=Cairo:wght@1000&family=Tajawal:wght@900&family=Vazirmatn&display=swap');
            @import url('https://fonts.googleapis.com/css2?family=Cairo:wght@1000&family=Tajawal:wght@400;900&family=Vazirmatn&display=swap');
            
            body {
                margin: 0;
                padding: 0;
                display: flex;
                align-items: center;
                justify-content: center;
                min-height: 100vh;
                background-color: #04364A;
                width: 100%;
                font-family: 'Vazirmatn', sans-serif;
            }
            
            #main-container {
                position: absolute;
                top: 100px;
                bottom: 100px;
                left: 100px;
                right: 100px;
                background-color: #176B87;
                box-shadow: rgba(0, 0, 0, 0.45) 0px 25px 20px -20px;
                margin-left: auto;
                margin-right: auto;
                border-radius: 30px;
            }
            
            #container {
                display: flex;
                justify-content: center;
                flex-wrap: wrap;
                align-items: center;
                text-align: center;
                box-sizing: border-box;
                position: relative;
            }
            
            #name {
                color: #64CCC5;
                font-size: 120px;
                font-family: 'Tajawal', sans-serif;
                position: absolute;
                top: -140px;
                text-shadow: rgba(0, 0, 0, 0.09) 0px 2px 1px, rgba(0, 0, 0, 0.09) 0px 4px 2px, rgba(0, 0, 0, 0.09) 0px 8px 4px, rgba(0, 0, 0, 0.09) 0px 16px 8px, rgba(0, 0, 0, 0.09) 0px 32px 16px;
            }
            
            #description {
                margin-top: 200px;
                margin-bottom: 0px;
                width: 100%;
                color: #64CCC5;
                font-family: 'Tajawal', sans-serif;
                font-size: 33px;
                margin-left: 20px;
                margin-right: 20px;
            }
            
            #username {
                position: absolute;
                bottom: 60px;
                color: #FFFFFF;
                font-size: 16px;
            }
            
            #bot {
                position: absolute;
                bottom: 20px;
                color: #FFFFFF;
                font-size: 15px;
                direction: rtl;
            }`,
            outputPath: 'output.png',
            width: 1180,
            height: 700,
            quality: 100,
            format: 'png',
            retryLimit: 3,
            puppeteerConfig: puppeteerConfig,
        });

        if (result?.success) {

            await ctx.replyWithPhoto({ source: result?.buffer, filename: random?.name + ".jpeg" }, {
                caption: message,
                parse_mode: 'HTML',
                reply_markup: button.reply_markup
            });

        }

        else {
            await ctx.reply(message, { parse_mode: 'HTML', reply_markup: button.reply_markup });
        }
    });

    client.action(/^name_study_(-?\d+)$/, async (ctx) => {
        await ctx.answerCbQuery().catch(() => {});
        const total = Names_Of_Allah.length;
        const idx = ((Number(ctx.match[1]) % total) + total) % total;
        const item = Names_Of_Allah[idx];
        const text = buildNameDevotionText(item, idx);
        const keyboard = Markup.inlineKeyboard([
            [
                Markup.button.callback('➡️ السابق', `name_study_${idx - 1}`),
                Markup.button.callback('🎲 عشوائي', `name_study_${Math.floor(Math.random() * total)}`),
                Markup.button.callback('التالي ⬅️', `name_study_${idx + 1}`),
            ],
            [Markup.button.callback('🖼️ بطاقة مصوّرة عشوائية', 'Names_Of_Allah')],
            [Markup.button.callback('الرجوع للقائمة الرئيسية 🏠', 'start')],
        ]);
        await safeEditOrReply(ctx, text, keyboard);
    });
}