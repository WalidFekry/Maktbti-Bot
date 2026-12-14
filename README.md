# بوت مكتبتي - Maktbti

<div align="center">
  <img align="center" src="./logo.png">

  <br><br>

  بوت إسلامي متكامل لتطبيق تيليجرام يقدم الخدمات اليومية التي يحتاجها المسلم في مكان واحد 🌿

  <br>

  يقول النبي ﷺ: *«من دلّ على خير؛ فله مثل أجر فاعله»*

  [جرّب بوت مكتبتي على تيليجرام](https://t.me/maktbti_bot)
</div>

---

## أبرز المميزات والأقسام

- **القرآن الكريم والتلاوات**: تلاوات لـ 158 قارئاً، قارئ للقرآن والبحث بالآية والسورة مع التفسير الميسر، و**رفيق ختمة القرآن** (خطة 30 / 60 يوماً).
- **الأذكار والأدعية**: حصن المسلم بالصوت والنص، **أذكار الصباح والمساء والنوم التفاعلية بالعدّاد**، **المسبحة الإلكترونية** بإحصائيات يومية، و**أدعية مأثورة حسب حالتك** (16 حالة – 80 دعاءً).
- **الأحاديث والقصص والفتاوى**: **الأربعون النووية** (42 حديثاً مع البحث)، **مكتبة القصص الإسلامية** (300 قصة موثقة في 7 أقسام مع البحث وتصميم بطاقات العبرة)، و**فتاوى الشيخ ابن باز** مع محرك بحث فوري وصوت.
- **استوديو تصميم البطاقات 🎨**: تصميم بطاقات قرآنية ودعوية عالية الجودة بـ 4 قوالب لونية مع إمكانية **تخصيص توقيع القناة/الاسم**.
- **أدوات المسلم اليومية**: **مواقيت الصلاة والعدّ التنازلي** لـ 66 مدينة (بدون API خارجي)، **التاريخ الهجري**، **العدّ التنازلي لرمضان والمناسبات الإسلامية**، **حاسبة الزكاة الشرعية**، و**سنن يوم الجمعة**.
- **التفاعل والمحتوى المرئي**: **مسابقات دينية** بـ 5 تصنيفات ولوحة متصدرين، **مفضلتي الشخصية**، **الوضع السريع (`@maktbti_bot`)** للمشاركة في أي محادثة، بالإضافة إلى أسماء الله الحسنى، الرقية الشرعية، صور وفيديوهات قرآنية.
- **النشر التلقائي الذكي**: جدولة تلقائية للأفراد والمجموعات والقنوات مع **إعدادات إشعارات مخصّصة** (`/settings`) لكل قسم.

---

## المتطلبات والتشغيل

- **Node.js `>= 22.12`**
- متصفح **Chromium** أو **Google Chrome**
- توكن البوت من [@BotFather](https://t.me/BotFather) *(ولتفعيل الوضع السريع أرسل `/setinline` في BotFather)*

### 1. إعداد ملف `config.json`

```json
{
  "token_telegram": "YOUR_TELEGRAM_BOT_TOKEN",
  "executablePath": "/usr/bin/chromium-browser",
  "BOT_OWNER_USERNAME": "your_username"
}
```

<details>
<summary>مسارات المتصفح الشائعة حسب نظام التشغيل</summary>

- **Linux**: `/usr/bin/google-chrome-stable` أو `/usr/bin/chromium` أو `/usr/bin/chromium-browser`
- **Windows**: `C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe`
- **macOS**: `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`

</details>

### 2. التثبيت والتشغيل

```bash
git clone https://github.com/WalidFekry/Maktbti-Bot
cd Maktbti-Bot
npm install
npm start
```

### 3. التشغيل الدائم باستخدام PM2

```bash
npm install pm2 -g
pm2 start index.js --name Maktbti-Bot
pm2 startup
pm2 save
```

*(اختياري – إعادة تشغيل مجدولة)*:
```bash
pm2 restart Maktbti-Bot --cron "30 23 * * *"
```

---

## نماذج من مخرجات البوت

<div align="center">
  <img align="center" src="./tafseerMouaser.jpeg">
  <br><br>
  <img align="center" src="./Hijri.jpeg">
  <br><br>
  <img align="center" src="./output.png">
  <br><br>
  <img align="center" src="./fatwas.jpg">
  <br><br>

  وفي الختام لا تنسنا من دعوة صالحة بظهر الغيب 🌿
</div>
