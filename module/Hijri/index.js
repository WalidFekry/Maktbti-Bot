import fs from 'fs-extra';
import CrateHtml from './CrateHtml.js';
import { withPage } from '../browserPool.js';

/**
 * تلتقط صورة لتقويم هجري باستخدام مجمع متصفح Puppeteer المشترك.
 */
export default async function Hijri_calendar(filename) {
    let Html;
    try {
        Html = await CrateHtml();

        const scre = await withPage(async (page) => {
            await page.setViewport({ width: 900, height: 100 });
            await page.goto(`file://${Html.htmlPath}`, {
                waitUntil: 'networkidle0',
                timeout: 60000,
            });
            const opts = { fullPage: true, type: 'jpeg', quality: 100 };
            if (filename) opts.path = filename;
            return page.screenshot(opts);
        });

        return {
            ...Html,
            buffer: scre,
        };
    } catch (error) {
        console.log('Error in Hijri_calendar:', error);
        return undefined;
    } finally {
        if (Html?.htmlPath) {
            fs.remove(Html.htmlPath).catch(() => {});
        }
    }
}
