import fs from 'fs-extra';
import path from 'node:path';
import { withPage } from '../browserPool.js';
import escapeHtml from '../escapeHtml.js';

const __dirname = path.resolve();
const templatePath = path.join(__dirname, 'module/eid_al_adha_generator/template.html');
const imagePath = path.join(__dirname, 'module/eid_al_adha_generator/template.png');
const cachedTemplate = fs.existsSync(templatePath) ? fs.readFileSync(templatePath, 'utf8') : '';
const cachedImageURI = fs.existsSync(imagePath)
    ? `data:image/png;base64,${fs.readFileSync(imagePath).toString('base64')}`
    : '';

export default async function eid_al_adha_generator(CONTENT, FILE_PATH, executablePath) {
    try {
        const html = cachedTemplate
            .replace('{{{imageSource}}}', cachedImageURI)
            .replace('{{Content}}', escapeHtml(CONTENT));

        return await withPage(async (page) => {
            await page.setViewport({ width: 1284, height: 1749 });
            await page.setContent(html, { waitUntil: 'load', timeout: 15000 });
            await Promise.race([
                page.evaluate(() => document.fonts.ready).catch(() => {}),
                new Promise((r) => setTimeout(r, 2000)),
            ]);
            const screenshotOptions = { type: 'jpeg', quality: 100 };
            if (FILE_PATH) screenshotOptions.path = FILE_PATH;
            return page.screenshot(screenshotOptions);
        }, executablePath);
    } catch (error) {
        console.error(`[${new Date().toLocaleString()}] ❌ Error occurred: ${error}`);
        return undefined;
    }
}
