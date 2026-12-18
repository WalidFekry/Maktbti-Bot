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

const fontFaceCss =
    (amiriFontUri ? `@font-face { font-family: 'AmiriLocal'; src: url('${amiriFontUri}') format('woff2'); font-display: block; }\n` : '') +
    (tajawalFontUri ? `@font-face { font-family: 'TajawalLocal'; src: url('${tajawalFontUri}') format('truetype'); font-display: block; }\n` : '');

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

/**
 * Generates a share-ready 1080x1350 portrait "Maktbti Wrapped" monthly faith summary card.
 */
export async function generateWrappedCard({ userName, periodLabel, stats = {} }) {
    const safeUser = escapeHtml(userName || 'مستخدم مكتبتي');
    const safePeriod = escapeHtml(periodLabel || 'حصادك الإيماني');

    const svg = (inner) =>
        `<svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="#f0d78c" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

    const tiles = [
        {
            icon: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
            label: 'التسبيح والاستغفار',
            val: `<bdi>${Number(stats.tasbeehTotal || 0).toLocaleString('en-US')}</bdi>`,
        },
        {
            icon: svg('<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>'),
            label: 'أيام الصيام التطوعي',
            val: `<bdi>${Number(stats.fastingCount || 0)}</bdi> يوم`,
        },
        {
            icon: svg('<path d="M12 2a7 7 0 0 0-7 7c0 3 2 5 3 7h8c1-2 3-4 3-7a7 7 0 0 0-7-7z"/><path d="M9 21h6"/><path d="M10 17h4"/>'),
            label: 'مقاطع الحفظ المنجزة',
            val: `<bdi>${Number(stats.memorizedCount || 0).toLocaleString('en-US')}</bdi>`,
        },
        {
            icon: svg('<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>'),
            label: 'تقدّم الختمة',
            val: `<bdi>${Number(stats.khatmaStep || 0)} / 30</bdi>`,
        },
        {
            icon: svg('<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>'),
            label: 'أيام العبادة المكتملة',
            val: `<bdi>${Number(stats.fullWorshipDays || 0)}</bdi> يوم`,
        },
        {
            icon: svg('<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>'),
            label: 'نقاط المسابقات',
            val: `<bdi>${Number(stats.quizScore || 0).toLocaleString('en-US')}</bdi>`,
        },
    ];

    const tilesHtml = tiles
        .map(
            (t) => `
      <div class="stat-tile">
        <div class="stat-icon">${t.icon}</div>
        <div class="stat-val">${t.val}</div>
        <div class="stat-label">${escapeHtml(t.label)}</div>
      </div>`
        )
        .join('');

    const htmlCode = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8">
<style>
${fontFaceCss}
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  width: 1080px;
  height: 1350px;
  background: radial-gradient(circle at 20% 10%, #0f4c3a 0%, #062119 52%, #03120d 100%);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 56px;
  color: #f4f7f5;
  font-family: 'TajawalLocal', 'Segoe UI', Tahoma, sans-serif;
}
.frame {
  width: 100%;
  height: 100%;
  border: 2px solid rgba(212, 175, 55, 0.55);
  border-radius: 34px;
  padding: 20px;
  background: rgba(255, 255, 255, 0.03);
}
.card {
  width: 100%;
  height: 100%;
  border: 1px solid rgba(212, 175, 55, 0.25);
  border-radius: 24px;
  padding: 54px 48px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  text-align: center;
}
.top-pill {
  display: inline-block;
  margin: 0 auto 18px;
  padding: 10px 30px;
  border-radius: 999px;
  border: 1px solid rgba(212, 175, 55, 0.65);
  background: rgba(212, 175, 55, 0.14);
  color: #f0d78c;
  font-size: 26px;
  font-weight: 700;
}
.title {
  font-family: 'AmiriLocal', Georgia, serif;
  font-size: 56px;
  font-weight: 700;
  color: #ffffff;
  margin-bottom: 10px;
}
.user-name {
  font-size: 32px;
  font-weight: 700;
  color: #34d399;
}
.grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 24px;
  margin: 34px 0;
}
.stat-tile {
  background: rgba(255, 255, 255, 0.055);
  border: 1px solid rgba(212, 175, 55, 0.28);
  border-radius: 22px;
  padding: 30px 22px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}
.stat-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 58px;
  height: 58px;
  border-radius: 16px;
  background: rgba(212, 175, 55, 0.12);
  border: 1px solid rgba(212, 175, 55, 0.3);
  margin-bottom: 4px;
}
.stat-val {
  font-size: 40px;
  font-weight: 700;
  color: #f0d78c;
  direction: rtl;
}
.stat-label {
  font-size: 23px;
  color: #d6e8e0;
}
.divider {
  width: 220px;
  height: 2px;
  margin: 0 auto 22px;
  background: linear-gradient(90deg, transparent, #d4af37, transparent);
}
.verse {
  font-family: 'AmiriLocal', Georgia, serif;
  font-size: 34px;
  color: #ffffff;
  margin-bottom: 14px;
}
.brand {
  font-size: 22px;
  color: #9ec8b8;
}
</style>
</head>
<body>
  <div class="frame">
    <div class="card">
      <div>
        <div class="top-pill">${safePeriod}</div>
        <div class="title">حصادك الإيماني في مكتبتي</div>
        <div class="user-name"><bdi>${safeUser}</bdi></div>
      </div>

      <div class="grid">${tilesHtml}</div>

      <div>
        <div class="divider"></div>
        <div class="verse">﴿ وَفِي ذَٰلِكَ فَلْيَتَنَافَسِ الْمُتَنَافِسُونَ ﴾</div>
        <div class="brand">بوت مكتبتي الإسلامي • <bdi>@maktbti_bot</bdi></div>
      </div>
    </div>
  </div>
</body>
</html>`;

    try {
        const buffer = await withPage(async (page) => {
            await page.setViewport({ width: 1080, height: 1350, deviceScaleFactor: 1 });
            await page.setContent(htmlCode, { waitUntil: 'load' });
            await page.evaluate(() => document.fonts.ready);
            return page.screenshot({ type: 'jpeg', quality: 94 });
        });
        return { success: true, buffer };
    } catch (error) {
        console.error('Error generating Wrapped card:', error);
        return { success: false, buffer: null };
    }
}
