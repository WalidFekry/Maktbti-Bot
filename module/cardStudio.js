import fs from 'fs-extra';
import path from 'path';
import { withPage } from './browserPool.js';
import escapeHtml from './escapeHtml.js';
import { onChatPurged } from './database_telegram.js';

const __dirname = path.resolve();

function loadFontDataUri(relPath, mime) {
    try {
        const fullPath = path.join(__dirname, relPath);
        if (!fs.existsSync(fullPath)) return null;
        return `data:${mime};base64,${fs.readFileSync(fullPath).toString('base64')}`;
    } catch {
        return null;
    }
}

const amiriFontUri = loadFontDataUri('./module/tafseerMouaser/font/Amiri.woff2', 'font/woff2');
const tajawalFontUri = loadFontDataUri('./module/fatwas/font/Tajawal/Tajawal-Bold.ttf', 'font/ttf');

export const CARD_THEMES = {
    emerald: {
        label: '🟢 الزمردي الداكن',
        bg: 'linear-gradient(135deg, #062c24 0%, #0d4a3d 100%)',
        cardBg: 'rgba(255, 255, 255, 0.08)',
        border: '#d4af37',
        text: '#f8f9fa',
        accent: '#e2c07d',
        sub: '#b8d8cf',
    },
    midnight: {
        label: '🔵 الليلي الملكي',
        bg: 'linear-gradient(135deg, #0b132b 0%, #1c2541 100%)',
        cardBg: 'rgba(255, 255, 255, 0.08)',
        border: '#6fffe9',
        text: '#ffffff',
        accent: '#6fffe9',
        sub: '#a9bcd0',
    },
    parchment: {
        label: '🟡 الكلاسيكي الذهبي',
        bg: 'linear-gradient(135deg, #f7f1e3 0%, #e9dec4 100%)',
        cardBg: 'rgba(255, 255, 255, 0.78)',
        border: '#a67c52',
        text: '#2c1e16',
        accent: '#7c5229',
        sub: '#6b5344',
    },
    burgundy: {
        label: '🔴 العنّابي الفاخر',
        bg: 'linear-gradient(135deg, #2b0a13 0%, #4e1525 100%)',
        cardBg: 'rgba(255, 255, 255, 0.08)',
        border: '#f3d9a4',
        text: '#fff8ee',
        accent: '#f3d9a4',
        sub: '#e3bfc7',
    },
};

const userRateLimits = new Map();
const MAX_CARDS_PER_HOUR = 5;
const HOUR_MS = 60 * 60 * 1000;

onChatPurged((idStr) => {
    userRateLimits.delete(idStr);
    userRateLimits.delete(Number(idStr));
});

export function checkCardRateLimit(userId) {
    const now = Date.now();
    if (userRateLimits.size > 2000) {
        for (const [k, list] of userRateLimits.entries()) {
            const valid = list.filter((t) => now - t < HOUR_MS);
            if (!valid.length) userRateLimits.delete(k);
            else userRateLimits.set(k, valid);
        }
    }
    const timestamps = (userRateLimits.get(userId) || []).filter((t) => now - t < HOUR_MS);
    if (timestamps.length >= MAX_CARDS_PER_HOUR) {
        return false;
    }
    timestamps.push(now);
    userRateLimits.set(userId, timestamps);
    return true;
}

export async function generateAyahCard({ title, mainText, footerName, themeKey = 'emerald' }) {
    const theme = CARD_THEMES[themeKey] || CARD_THEMES.emerald;
    const safeTitle = escapeHtml(title || '');
    const safeMain = escapeHtml(mainText || '');
    const safeFooter = escapeHtml(footerName || '');

    const fontFaces = `
${amiriFontUri ? `@font-face { font-family: 'AmiriLocal'; src: url('${amiriFontUri}') format('woff2'); font-weight: 400 700; font-display: swap; }` : ''}
${tajawalFontUri ? `@font-face { font-family: 'TajawalLocal'; src: url('${tajawalFontUri}') format('truetype'); font-weight: 700; font-display: swap; }` : ''}
`;

    const htmlCode = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8">
<style>
${fontFaces}
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body {
  width: 1080px;
  min-height: 1080px;
  background: ${theme.bg};
  font-family: 'AmiriLocal', 'TajawalLocal', 'Segoe UI', Tahoma, serif;
}
body {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 64px;
}
.frame {
  width: 100%;
  border: 3px solid ${theme.border};
  border-radius: 32px;
  padding: 20px;
}
.card {
  width: 100%;
  min-height: 900px;
  background: ${theme.cardBg};
  border-radius: 22px;
  padding: 64px 56px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: center;
  text-align: center;
}
.badge {
  font-family: 'TajawalLocal', 'Segoe UI', Tahoma, sans-serif;
  font-size: 30px;
  font-weight: 700;
  color: ${theme.accent};
  border: 2px solid ${theme.border};
  border-radius: 50px;
  padding: 14px 40px;
  margin-bottom: 36px;
}
.ayah {
  font-size: 52px;
  line-height: 2.0;
  color: ${theme.text};
  margin: auto 0;
  padding: 20px 12px;
  word-break: break-word;
}
.divider {
  width: 240px;
  height: 2px;
  background: ${theme.border};
  opacity: 0.7;
  margin: 40px 0 28px;
}
.footer {
  font-family: 'TajawalLocal', 'Segoe UI', Tahoma, sans-serif;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.author {
  font-size: 26px;
  font-weight: 700;
  color: ${theme.accent};
}
.brand {
  font-size: 20px;
  color: ${theme.sub};
}
</style>
</head>
<body>
  <div class="frame">
    <div class="card">
      ${safeTitle ? `<div class="badge">${safeTitle}</div>` : ''}
      <div class="ayah">${safeMain}</div>
      <div class="divider"></div>
      <div class="footer">
        ${safeFooter ? `<div class="author"><bdi>${safeFooter}</bdi></div>` : ''}
        <div class="brand">تم التصميم بواسطة بوت مكتبتي • <bdi>@maktbti_bot</bdi></div>
      </div>
    </div>
  </div>
</body>
</html>`;

    try {
        const buffer = await withPage(async (page) => {
            await page.setViewport({ width: 1080, height: 1080, deviceScaleFactor: 1 });
            await page.setContent(htmlCode, { waitUntil: 'load' });
            await page.evaluate(() => document.fonts.ready);

            const contentHeight = await page.evaluate(() => Math.max(1080, document.body.scrollHeight));
            if (contentHeight > 1080) {
                await page.setViewport({ width: 1080, height: contentHeight, deviceScaleFactor: 1 });
            }

            return page.screenshot({
                type: 'jpeg',
                quality: 95,
            });
        });

        return { success: true, buffer };
    } catch (error) {
        console.error('Error generating Ayah card:', error);
        return { success: false, buffer: null };
    }
}
