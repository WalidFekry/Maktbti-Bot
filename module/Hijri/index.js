import { launch } from 'puppeteer';
import fs from 'fs-extra';
import path from 'path';
import CrateHtml from './CrateHtml.js';
import getPuppeteerLaunchOptions from '../puppeteerConfig.js';

/**
 * القائمة Hijri_calendar هي وظيفة لالتقاط صورة لتقويم هجري وحفظها في ملف.
 *
 * @param {string} filename - اسم الملف الذي ستتم حفظ الصورة فيه.
 * @returns {Object} - كائن يحتوي على محتوى الصفحة النصية وملف الصورة.
 */
export default async function Hijri_calendar(filename) {
  let browser;

  try {
    // إنشاء صفحة HTML
    let Html = await CrateHtml();

    // الحصول على المسار الكامل للمجلد الحالي
    let __dirname = path.resolve();

    // قراءة ملف التكوين
    let config = fs.readJSONSync(path.join(__dirname, './config.json'));

    // خيارات تشغيل المتصفح
    const launchOptions = getPuppeteerLaunchOptions(config?.executablePath, ['--start-maximized']);

    // إطلاق المتصفح
    browser = await launch(launchOptions);

    // إنشاء صفحة جديدة
    let page = await browser.newPage();

    // تعيين حجم العرض للصفحة
    await page.setViewport({ width: 900, height: 100 });

    // التوجه إلى صفحة التقويم الهجري المحلية
    await page.goto(`file://${path.join(__dirname, './module/Hijri/index.html')}`, {
      waitUntil: 'networkidle0',
      timeout: 600000
    });

    // التقاط صورة للصفحة بالكامل
    let scre = await page.screenshot({ path: filename, fullPage: true, quality: 100 });

    // تمكين ذاكرة التخزين المؤقتة للصفحة
    await page.setCacheEnabled(true);

    return {
      ...Html,
      buffer: scre
    };
  } catch (error) {
    console.log('Error in Hijri_calendar:', error);
    return undefined;
  } finally {
    // إغلاق المتصفح في حالة الخطأ أو النجاح
    if (browser) {
      try { await browser.close(); } catch { /* ignore */ }
    }
  }
}
