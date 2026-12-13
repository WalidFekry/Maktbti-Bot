import fs from 'fs-extra';
import CrateHtml from './CrateHtml.js';
import { withPage } from '../browserPool.js';

export default async function tafseermouaser(filename) {
    let Html;
    try {
        Html = await CrateHtml();

        const buffer = await withPage(async (page) => {
            await page.setViewport({ width: 700, height: 100 });
            await page.goto(`file://${Html.htmlPath}`, {
                waitUntil: 'networkidle0',
                timeout: 60000,
            });
            const opts = { fullPage: true, type: 'jpeg', quality: 100 };
            if (filename) opts.path = filename;
            return page.screenshot(opts);
        });

        return {
            buffer,
            filename,
            suraID: Html?.suraID,
            sura: Html?.sura,
            suraEn: Html?.suraEn,
            ayahID: Html?.ayahID,
            ayah: Html?.ayah,
            jozz: Html?.jozz,
            page: Html?.page,
            verses: Html?.verses,
            words: Html?.words,
            letters: Html?.letters,
            descent: Html?.descent,
            tafseer: Html?.tafseer,
        };
    } catch (error) {
        console.log(error);
        return undefined;
    } finally {
        if (Html?.htmlPath) {
            fs.remove(Html.htmlPath).catch(() => {});
        }
    }
}
