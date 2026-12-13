import fs from 'fs-extra';
import path from 'path';

const __dirname = path.resolve();
const tafseerMouaser = fs.readJSONSync(path.join(__dirname, './files/json/tafseerMouaser.json'));
const quran = fs.readJSONSync(path.join(__dirname, './files/json/quran.json'));

export default async function getRandomAyah() {
    /**
     * اختيار عشوائي من التفسير الميسر
     */
    let randomTfs = tafseerMouaser[Math.floor(Math.random() * tafseerMouaser.length)];
    
    /**
     * البحث عن سورة معينة في ملف القرآن باستخدام رقم السورة
     */
    let sura = quran.find(e => String(e?.number) === randomTfs?.sura_no);
    
    /**
     * البحث عن آية معينة في السورة باستخدام رقم الآية
     */
    let ayah = sura?.array_verses[0].find(e => String(e?.id) === randomTfs?.aya_no);

    /**
     * إرجاع النتائج
     */
    return {
        suraID: sura?.number,
        sura: sura?.name,
        suraEn: sura?.name_translation,
        ayahID: ayah?.id,
        ayah: `﴿ ${ayah?.ar} ﴾`,
        jozz: randomTfs?.jozz,
        page: randomTfs?.page,
        verses: sura?.number_verses,
        words: sura?.number_words,
        letters: sura?.number_letters,
        descent: sura?.descent,
        tafseer: randomTfs?.aya_tafseer
    }
}