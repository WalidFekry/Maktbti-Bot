import { withPage } from './browserPool.js';

/**
 * تحويل الصفحة HTML و CSS إلى صورة باستخدام مجمع متصفح Puppeteer المشترك.
 */
export default async function convertHTMLandCSSToImage(options) {
    const result = {
        success: false,
        message: '',
        imagePath: '',
        buffer: null,
    };

    const retryLimit = options?.retryLimit || 2;

    try {
        await withPage(async (page) => {
            for (let retryCount = 0; retryCount < retryLimit; retryCount++) {
                try {
                    await page.setViewport({
                        width: options?.width || 1200,
                        height: options?.height || 800,
                    });

                    if (options?.htmlCode) {
                        await page.setContent(options.htmlCode, { waitUntil: 'load' });
                    }

                    if (options?.url) {
                        await page.goto(options.url, { waitUntil: 'networkidle0', timeout: 60000 });
                    }

                    if (options?.cssCode) {
                        await page.addStyleTag({ content: options.cssCode });
                    }

                    await page.evaluate(() => document.fonts.ready).catch(() => {});

                    const screenshotOptions = {
                        fullPage: true,
                    };

                    if (options?.outputPath) {
                        screenshotOptions.path = options.outputPath;
                    }

                    if (options?.format === 'jpg' || options?.format === 'jpeg') {
                        screenshotOptions.type = 'jpeg';
                    } else if (options?.format === 'webp') {
                        screenshotOptions.type = 'webp';
                    }

                    const screenshot = await page.screenshot(screenshotOptions);

                    result.success = true;
                    result.message = `تم تحويل الصفحة إلى صورة وحفظها في ${options?.outputPath || 'buffer'}`;
                    result.imagePath = options?.outputPath || '';
                    result.buffer = screenshot;
                    break;
                } catch (error) {
                    result.message = `حدث خطأ: ${error}`;
                    console.error(result.message);
                }
            }
        }, options?.puppeteerConfig?.executablePath);
    } catch (error) {
        result.message = `Failed to render with Puppeteer pool: ${error}`;
        console.error(result.message);
    }

    if (!result.success) {
        result.message = `لم يتمكن من تحويل الصفحة بنجاح بعد ${retryLimit} محاولات.`;
        console.error(result.message);
    }

    return result;
}
