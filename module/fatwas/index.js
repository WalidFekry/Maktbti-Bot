import fs from 'fs-extra';
import path from 'path';
import CrateHtml from './CrateHtml.js';
import convertHTMLandCSSToImage from '../convertHTMLandCSSToImage.js';
import getPuppeteerLaunchOptions from '../puppeteerConfig.js';


export default async function fatwas(username) {

    try {
        const __dirname = path.resolve();
        const config = fs.readJSONSync(path.join(__dirname, './config.json'));
        const puppeteerConfig = getPuppeteerLaunchOptions(config?.executablePath);
        // إنشاء صفحة HTML
        const Html = await CrateHtml(username);
        const result = await convertHTMLandCSSToImage({
            outputPath: `./module/fatwas/${Html?.filename}.png`,
            width: 1000,
            height: 0,
            quality: 100,
            format: 'png',
            retryLimit: 3,
            url: `file://${path.join(__dirname, Html?.path)}`,
            puppeteerConfig: puppeteerConfig,
        });

        if (result?.success) {
            return {
                ...Html,
                ...result
            }
        }

        else {
            return {
                ...Html
            }
        }
    } catch (error) {
        console.log(error);
    }
}


