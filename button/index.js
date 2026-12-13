import start from './start.js';
import quran from './quran.js';
import hisnmuslim from './hisnmuslim.js';
import adhkar from './adhkar.js';
import adhkarRoutine from './adhkar_routine.js';
import hadith from './hadith.js';
import quranReader from './quran_reader.js';
import video from './video.js';
import photo from './photo.js';
import Names_Of_Allah from './Names_Of_Allah.js';
import tafseer from './tafseer.js';
import Hijri from './Hijri.js';
import info from './info.js';
import fatwas from './fatwas.js';
import question from './question.js';
import share from './share.js';
import roqia from './roqia.js';
import fridaySunan from './friday_sunan.js';
import notificationSettings from './notification_settings.js';
import cardStudio from './card_studio.js';

export default async function button(client, Markup) {
    try {
        await start(client, Markup);
        await quran(client, Markup);
        await quranReader(client, Markup);
        await hisnmuslim(client, Markup);
        await adhkar(client, Markup);
        await adhkarRoutine(client, Markup);
        await hadith(client, Markup);
        await video(client, Markup);
        await photo(client, Markup);
        await Names_Of_Allah(client, Markup);
        await tafseer(client, Markup);
        await Hijri(client, Markup);
        await info(client, Markup);
        await fatwas(client, Markup);
        await share(client, Markup);
        await roqia(client, Markup);
        await question(client, Markup);
        await fridaySunan(client, Markup);
        await notificationSettings(client, Markup);
        await cardStudio(client, Markup);
    } catch (error) {
        console.error('An error occurred:', error);
    }
}
