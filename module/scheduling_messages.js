import fs from "fs-extra";
import path from "path";
import moment from "moment-hijri";
import get_database_telegram from "./get_database_telegram.js";
import tafseerMouaser from "./tafseerMouaser/index.js";
import Hijri from "./Hijri/index.js";
import error_handling from "./error_handling.js";
import axios from "axios";
import { sleep, createBroadcastQueue } from "./broadcastUtils.js";
import { isSubscribed } from "../button/notification_settings.js";
import { removeDeadChat } from "./database_telegram.js";
import escapeHtml from "./escapeHtml.js";
import { nextRotatedIndex, claimSeasonKey } from "./schedulerState.js";
import { getTodaySeasonalCampaign } from "./seasonalCampaigns.js";
import { hadiths as allHadiths } from "./hadithStore.js";

const ADMIN_ID = 351688450;

// ✅ فحص صلاحية الفيديو
async function isValidVideo(url) {
  try {
    const response = await axios.head(url, { timeout: 5000 });
    const contentType = response.headers["content-type"] || "";
    return response.status === 200 && contentType.startsWith("video");
  } catch {
    return false;
  }
}

// ✅ معرفة حجم الملف (بـ MB)
async function getFileSize(url) {
  try {
    const response = await axios.head(url, { timeout: 10000 });
    const size = response.headers["content-length"];
    if (!size) return "0 MB";
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  } catch {
    return "0 MB";
  }
}

// ✅ دوال الإرسال مع Retry محسّنة
async function sendMediaWithRetry(
  client,
  chatId,
  media,
  method,
  caption,
  attempt = 1,
  replyMarkup = undefined
) {
  try {
    const extra = method === "sendMessage"
      ? { parse_mode: "HTML" }
      : { parse_mode: "HTML", caption };
    if (replyMarkup) extra.reply_markup = replyMarkup;
    await client.telegram[method](chatId, media, extra);
  } catch (error) {
    const desc = error.response?.description || "";
    const code = error.response?.error_code;

    // 🔁 التعامل مع Rate Limit
    if ((code === 429 || desc.includes("Too Many Requests")) && attempt < 5) {
      const retryAfter = (error.response.parameters?.retry_after || 5) * 1000;
      console.warn(`⚠️ Rate limit hit. Waiting ${retryAfter / 1000}s...`);
      await sleep(retryAfter);
      return sendMediaWithRetry(
        client,
        chatId,
        media,
        method,
        caption,
        attempt + 1,
        replyMarkup
      );
    }

    // ⏳ إعادة المحاولة لو Timeout
    if ((code === 504 || desc.includes("Timeout")) && attempt < 5) {
      console.log(`⏳ Timeout... retrying in 5s`);
      await sleep(5000);
      return sendMediaWithRetry(
        client,
        chatId,
        media,
        method,
        caption,
        attempt + 1,
        replyMarkup
      );
    }

    // 🚫 حذف وتجاهل الحسابات المحذوفة أو التي حظرت/طردت البوت أو القنوات بدون صلاحية نشر
    if (
      desc.includes("bot was blocked") ||
      desc.includes("user is deactivated") ||
      desc.includes("chat not found") ||
      desc.includes("bot was kicked") ||
      desc.includes("need administrator rights") ||
      desc.includes("not enough rights") ||
      desc.includes("have no rights to send") ||
      desc.includes("CHAT_WRITE_FORBIDDEN") ||
      desc.includes("bot is not a member") ||
      desc.includes("channel direct messages topic")
    ) {
      const removed = removeDeadChat(chatId);
      console.log(`🚫 Skipped ${chatId}${removed ? " (removed from DB)" : ""}: ${desc}`);
      return;
    }

    // 📦 أي خطأ تاني نبعته لـ error_handling
    await error_handling(error, client);
  }

  // 🕐 تأخير بسيط بعد الإرسال الناجح لتجنب rate limit
  await sleep(300);
}

const sendPhotoWithRetry = (client, id, photo, caption, replyMarkup) =>
  sendMediaWithRetry(client, id, photo, "sendPhoto", caption, 1, replyMarkup);

const sendVideoWithRetry = (client, id, video, caption, replyMarkup) =>
  sendMediaWithRetry(client, id, video, "sendVideo", caption, 1, replyMarkup);

const sendAudioWithRetry = (client, id, audio, caption, replyMarkup) =>
  sendMediaWithRetry(client, id, audio, "sendAudio", caption, 1, replyMarkup);

// ✅ نظام الإرسال المجمع المحسّن
async function broadcastOptimized(client, users, fn, label = "event") {
  const BATCH_SIZE = label === "time_quran" ? 20 : 50;
  const BATCH_DELAY = label === "time_quran" ? 3000 : 1500;
  const USER_DELAY = label === "time_quran" ? 600 : 100;
  const PARALLEL_LIMIT = label === "time_quran" ? 3 : 10; // 🆕 إرسال جزئي متوازي

  let success = 0;
  let failed = 0;

  const startTime = new Date();
  console.log("\n═════════════════════════════════════════");
  console.log(`🚀 Starting broadcast: ${label}`);
  console.log(`👥 Users: ${users.length}`);
  console.log(`📦 Batch Size: ${BATCH_SIZE}`);
  console.log(`⚡ Parallel Limit: ${PARALLEL_LIMIT}`);
  console.log(`⏳ User Delay: ${USER_DELAY}ms`);
  console.log(`⏳ Batch Delay: ${BATCH_DELAY}ms`);
  console.log("═════════════════════════════════════════\n");

  for (let i = 0; i < users.length; i += BATCH_SIZE) {
    const batch = users.slice(i, i + BATCH_SIZE);
    console.log(
      `📦 Sending batch ${Math.floor(i / BATCH_SIZE) + 1}/${Math.ceil(
        users.length / BATCH_SIZE
      )}...`
    );

    // 🧠 تقسيم الدفعة إلى مجموعات فرعية متوازية
    for (let j = 0; j < batch.length; j += PARALLEL_LIMIT) {
      const group = batch.slice(j, j + PARALLEL_LIMIT);

      await Promise.allSettled(
        group.map(async (u) => {
          try {
            await fn(u);
            success++;
          } catch (err) {
            failed++;
            await error_handling(err, client);
          }
        })
      );

      // 🕐 انتظار بسيط بعد كل مجموعة صغيرة
      await sleep(USER_DELAY);
    }

    console.log(`✅ Batch done, waiting ${BATCH_DELAY / 1000}s...`);
    await sleep(BATCH_DELAY);
  }

  const endTime = new Date();
  const totalSeconds = Math.floor((endTime - startTime) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  let durationText = "";
  if (hours > 0) durationText += `${hours} ساعة `;
  if (minutes > 0) durationText += `${minutes} دقيقة `;
  durationText += `${seconds} ثانية`;

  const startText = new Date(startTime).toLocaleString("ar-EG");
  const endText = new Date(endTime).toLocaleString("ar-EG");

  const summary =
    `📢 <b>Broadcast Done</b>\n\n` +
    `📌 النوع: ${label}\n` +
    `✅ تم الإرسال: ${success}\n` +
    `❌ فشل: ${failed}\n` +
    `👥 المستخدمين: ${users.length}\n` +
    `🕒 المدة: ${durationText}\n` +
    `🕓 البداية: ${startText}\n` +
    `🕔 النهاية: ${endText}`;

  console.log("\n═════════════════════════════════════════");
  console.log(`🏁 Finished ${label}`);
  console.log(`✅ Sent: ${success} | ❌ Failed: ${failed}`);
  console.log(`🕒 Duration: ${durationText}`);
  console.log("═════════════════════════════════════════\n");

  try {
    await client.telegram.sendMessage(ADMIN_ID, summary, {
      parse_mode: "HTML",
    });
  } catch (err) {
    console.log("⚠️ فشل إرسال إشعار الإدارة:", err.message);
  }
}

// 🧠 نظام انتظار للإرسال (Queue)
const safeBroadcast = createBroadcastQueue();

// ✅ الجدولة الأساسية
export default async function scheduling_messages(client) {
  let lastMinuteKey = "";

  return setInterval(async () => {
    try {
    const __dirname = path.resolve();
    const minuteKey = moment().locale("en-EN").format("YYYY-MM-DD HH:mm");
    if (minuteKey === lastMinuteKey) return;
    lastMinuteKey = minuteKey;

    const time = moment().locale("en-EN").format("LT");

    const time_Hijri = ["12:05 AM"];
    const time_quran = ["3:00 AM"];
    const time_adhkar_morning = ["6:30 AM"];
    const time_video = ["8:00 AM"];
    const time_friday = ["9:00 AM"];
    const time_seasonal = ["10:00 AM"];
    const time_hadith = ["10:30 AM"];
    const time_photo = ["12:05 PM"];
    const time_tafseer = ["3:00 PM"];
    const time_friday_maghrib = ["4:30 PM"];
    const time_adhkar_evening = ["5:00 PM"];
    const time_story = ["6:30 PM"];
    const time_khatma = ["7:00 PM"];
    const time_quote = ["8:00 PM"];

    const GetAllUsers = await get_database_telegram("all");
    console.log(`⏰ Current Time: ${time} | Users: ${GetAllUsers.length}`);

    // 🕌 سنن يوم الجمعة (الجمعة 9:00 AM)
    if (moment().day() === 5 && time_friday.includes(time)) {
      console.log("🕌 Starting Friday Sunan broadcast...");
      const fridayUsers = GetAllUsers.filter((u) => isSubscribed(u, "friday"));
      const mp3quran = fs.readJsonSync(path.join(__dirname, "./files/json/mp3quran.json"));
      const randomReader = mp3quran[Math.floor(Math.random() * mp3quran.length)];
      const kahf = randomReader?.audio?.find((a) => String(a.id) === "18");

      let fridayMessage =
        "🕌 <b>جمعة مباركة – تذكير بسنن يوم الجمعة</b>\n\n" +
        "1️⃣ <b>قراءة سورة الكهف:</b> «مَنْ قَرَأَ سُورَةَ الكَهْفِ فِي يَوْمِ الجُمُعَةِ أَضَاءَ لَهُ مِنَ النُّورِ مَا بَيْنَ الجُمُعَتَيْنِ».\n" +
        "2️⃣ <b>الإكثار من الصلاة على النبي ﷺ:</b> اللهم صلِّ وسلِّم على نبينا محمد.\n" +
        "3️⃣ <b>الغُسل والتطيّب والتبكير لصلاة الجمعة.</b>\n" +
        "4️⃣ <b>تحرّي ساعة الاستجابة</b> آخر ساعة بعد العصر قبل المغرب.\n";

      if (kahf?.link) {
        fridayMessage += `\n🎧 <b>استمع لسورة الكهف</b> بصوت القارئ ${randomReader.name}:\n${kahf.link}`;
      }

      const fridayMarkup = {
        inline_keyboard: [[{ text: "📖 قراءة سورة الكهف", callback_data: "qread_p_18_1" }]],
      };

      await safeBroadcast("time_friday", async () => {
        await broadcastOptimized(
          client,
          fridayUsers,
          async (user) => {
            await sendMediaWithRetry(client, user.id, fridayMessage, "sendMessage", undefined, 1, fridayMarkup);
          },
          "time_friday"
        );
      });
    }

    // 🌇 تذكير ساعة الاستجابة قبل مغرب الجمعة (4:30 PM)
    if (moment().day() === 5 && time_friday_maghrib.includes(time)) {
      const fridayUsers = GetAllUsers.filter((u) => isSubscribed(u, "friday"));
      const msg =
        "🌇 <b>تذكير بساعة الاستجابة يوم الجمعة</b>\n\n" +
        "نحن الآن في آخر ساعات يوم الجمعة قبل المغرب — ساعة لا يوافقها عبد مسلم يسأل الله شيئاً إلا أعطاه إياه.\n" +
        "ارفع يديك بالدعاء لنفسك وأهلك والمسلمين 🌿\n\n#بوت_مكتبتي | @maktbti_bot";
      const markup = {
        inline_keyboard: [[{ text: "🤲 أدعية مأثورة", callback_data: "duas_mood" }]],
      };
      await safeBroadcast("time_friday_maghrib", async () => {
        await broadcastOptimized(
          client,
          fridayUsers,
          async (user) => {
            await sendMediaWithRetry(client, user.id, msg, "sendMessage", undefined, 1, markup);
          },
          "time_friday_maghrib"
        );
      });
    }

    // ☀️ أذكار الصباح (6:30 AM)
    if (time_adhkar_morning.includes(time)) {
      const adhkarUsers = GetAllUsers.filter((u) => isSubscribed(u, "adhkar"));
      const msg =
        "☀️ <b>صباح الخير بذكر الله</b>\n\n" +
        "لا تنسَ حصنك اليومي من <b>أذكار الصباح</b>؛ ابدأ الآن بالعدّاد التفاعلي بضغطة واحدة 🌿";
      const markup = {
        inline_keyboard: [[{ text: "☀️ ابدأ أذكار الصباح بالعدّاد", callback_data: "adhkar_set_1" }]],
      };
      await safeBroadcast("time_adhkar_morning", async () => {
        await broadcastOptimized(
          client,
          adhkarUsers,
          async (user) => {
            await sendMediaWithRetry(client, user.id, msg, "sendMessage", undefined, 1, markup);
          },
          "time_adhkar_morning"
        );
      });
    }

    // 🌙 أذكار المساء (5:00 PM)
    if (time_adhkar_evening.includes(time)) {
      const adhkarUsers = GetAllUsers.filter((u) => isSubscribed(u, "adhkar"));
      const msg =
        "🌙 <b>مساء الطمأنينة بذكر الله</b>\n\n" +
        "حان وقت <b>أذكار المساء</b>؛ اقرأها الآن بسهولة مع العدّاد التفاعلي 🌿";
      const markup = {
        inline_keyboard: [[{ text: "🌙 ابدأ أذكار المساء بالعدّاد", callback_data: "adhkar_set_1" }]],
      };
      await safeBroadcast("time_adhkar_evening", async () => {
        await broadcastOptimized(
          client,
          adhkarUsers,
          async (user) => {
            await sendMediaWithRetry(client, user.id, msg, "sendMessage", undefined, 1, markup);
          },
          "time_adhkar_evening"
        );
      });
    }

    // 🌙 حملات المواسم والمناسبات الإسلامية التلقائية (10:00 AM)
    if (time_seasonal.includes(time)) {
      const campaign = getTodaySeasonalCampaign();
      if (campaign && claimSeasonKey(campaign.key)) {
        const seasonalUsers = GetAllUsers.filter((u) => isSubscribed(u, "seasonal"));
        const markup = {
          inline_keyboard: [[{ text: "🎉 بطاقات التهنئة والمناسبات", callback_data: "greeting_cards" }]],
        };
        await safeBroadcast(`seasonal_${campaign.key}`, async () => {
          await broadcastOptimized(
            client,
            seasonalUsers,
            async (user) => {
              await sendMediaWithRetry(client, user.id, campaign.message, "sendMessage", undefined, 1, markup);
            },
            `seasonal_${campaign.key}`
          );
        });
      }
    }

    // 📜 حديث يومي من مكتبة الأحاديث الصحيحة بدون تكرار (10:30 AM)
    if (time_hadith.includes(time)) {
      const hadithUsers = GetAllUsers.filter((u) => isSubscribed(u, "hadith"));
      const idx = nextRotatedIndex("hadith", allHadiths.length);
      const h = allHadiths[idx];
      if (h) {
        const bodyBlock = h.narrator
          ? `عن ${escapeHtml(h.narrator)}: «${escapeHtml(h.text)}»`
          : escapeHtml(h.text);
        const benefitLine = h.benefit ? `\n💡 <b>الفائدة:</b> ${escapeHtml(h.benefit)}` : "";
        const msg =
          `<b>📜 حديث اليوم – ${escapeHtml(h.category)} (${h.id}/${allHadiths.length})</b>\n` +
          `<b>🏷️ ${escapeHtml(h.title)}</b>\n\n` +
          `${bodyBlock}\n\n` +
          `📚 <b>المصدر:</b> ${escapeHtml(h.source)}` +
          `${benefitLine}\n\n#بوت_مكتبتي | @maktbti_bot`;
        const markup = {
          inline_keyboard: [
            [
              { text: "⭐ حفظ في المفضلة", callback_data: `fav_hadith_${h.id}` },
              { text: "📜 الحديث التالي", callback_data: `hadith_id_${h.id < allHadiths.length ? h.id + 1 : 1}` },
            ],
            [{ text: "📋 تصفح أقسام الأحاديث", callback_data: "hadith_list" }],
          ],
        };
        await safeBroadcast("time_hadith", async () => {
          await broadcastOptimized(
            client,
            hadithUsers,
            async (user) => {
              await sendMediaWithRetry(client, user.id, msg, "sendMessage", undefined, 1, markup);
            },
            "time_hadith"
          );
        });
      }
    }

    // 📚 قصة وعبرة يومية بدون تكرار (6:30 PM)
    if (time_story.includes(time)) {
      const storyUsers = GetAllUsers.filter((u) => isSubscribed(u, "story"));
      const stories = fs.readJsonSync(path.join(__dirname, "./files/json/stories.json"));
      const idx = nextRotatedIndex("story", stories.length);
      const s = stories[idx];
      if (s) {
        const sourceLine = s.source ? `\n📖 <b>المصدر:</b> ${escapeHtml(s.source)}` : "";
        const msg =
          `<b>📚 قصة وعبرة (${escapeHtml(s.category)})</b>\n` +
          `<b>🏷️ ${escapeHtml(s.title)}</b>\n\n` +
          `${escapeHtml(s.body)}\n\n` +
          `💡 <b>العبرة المستفادة:</b>\n${escapeHtml(s.lesson)}` +
          `${sourceLine}\n\n#بوت_مكتبتي | @maktbti_bot`;
        const markup = {
          inline_keyboard: [[{ text: "📚 تصفح المزيد من القصص", callback_data: "stories_list" }]],
        };
        await safeBroadcast("time_story", async () => {
          await broadcastOptimized(
            client,
            storyUsers,
            async (user) => {
              await sendMediaWithRetry(client, user.id, msg, "sendMessage", undefined, 1, markup);
            },
            "time_story"
          );
        });
      }
    }

    // 🎯 تذكير ورد ختمة القرآن (7:00 PM - للمشتركين في الختمة فقط)
    if (time_khatma.includes(time)) {
      const khatmaUsers = GetAllUsers.filter(
        (u) => u?.khatma && isSubscribed(u, "khatma_reminder")
      );
      if (khatmaUsers.length > 0) {
        const msg =
          "🎯 <b>تذكير بورد ختمة القرآن اليومي</b>\n\n" +
          "لا تجعل يومك يمضي دون قراءة وردك من كتاب الله؛ خطوات قليلة كل يوم تصنع ختمة كاملة 🌿";
        const markup = {
          inline_keyboard: [[{ text: "📖 متابعة ورد اليوم", callback_data: "khatma" }]],
        };
        await safeBroadcast("time_khatma", async () => {
          await broadcastOptimized(
            client,
            khatmaUsers,
            async (user) => {
              await sendMediaWithRetry(client, user.id, msg, "sendMessage", undefined, 1, markup);
            },
            "time_khatma"
          );
        });
      }
    }

    // 📷 الصور (تدوير بدون تكرار)
    if (time_photo.includes(time)) {
      console.log("🖼️ Starting photo broadcast...");
      const photoUsers = GetAllUsers.filter((u) => isSubscribed(u, "photo"));
      const photos = fs.readJsonSync(
        path.join(__dirname, "./files/json/photo.json")
      );
      const selectedPhoto = photos[nextRotatedIndex("photo", photos.length)];
      await safeBroadcast("time_photo", async () => {
        await broadcastOptimized(
          client,
          photoUsers,
          async (user) => {
            await sendPhotoWithRetry(client, user.id, { url: selectedPhoto });
          },
          "time_photo"
        );
      });
    }

// 🎥 الفيديو (موحد من API)
else if (time_video.includes(time)) {
  console.log("🎬 Preparing unified video from API (cached)...");

  const photos = fs.readJsonSync(
    path.join(__dirname, "./files/json/photo.json")
  );

  try {
    // 1️⃣ جلب فيديو من الـ API
    const apiResponse = await axios.get(
      "https://post.walid-fekry.com/maktbti-plus/api/get_random_video.php",
      { timeout: 10000 }
    );

    const data = apiResponse.data;

    if (!data.success || !Array.isArray(data.data) || !data.data.length) {
      throw new Error("No videos returned from API");
    }

    const randomVideo = data.data[0];
    const videoUrl = randomVideo.full_path;

    console.log("🎥 Selected video:", videoUrl);

    // 2️⃣ فحص صلاحية الفيديو
    const valid = await isValidVideo(videoUrl);
    if (!valid) throw new Error("Invalid video");

    let fileId;

    try {
      // 3️⃣ رفع الفيديو مرة واحدة فقط
      const sent = await client.telegram.sendVideo(
        ADMIN_ID,
        { url: videoUrl }
      );

      fileId = sent?.video?.file_id;
      if (!fileId) throw new Error("file_id not returned");
    } catch (uploadErr) {
      console.warn("⚠️ Upload failed, fallback to photo");
      throw uploadErr;
    }

    // 4️⃣ broadcast باستخدام file_id
    const videoUsers = GetAllUsers.filter((u) => isSubscribed(u, "video"));
    await safeBroadcast("time_video", async () => {
      await broadcastOptimized(
        client,
        videoUsers,
        async (user) => {
          await sendVideoWithRetry(client, user.id, fileId);
        },
        "time_video"
      );
    });

  } catch (err) {
    console.error("❌ Video API failed:", err.message);

    const randomPhoto = photos[Math.floor(Math.random() * photos.length)];
    const videoUsers = GetAllUsers.filter((u) => isSubscribed(u, "video"));

    await safeBroadcast("time_video_fallback", async () => {
      await broadcastOptimized(
        client,
        videoUsers,
        async (user) => {
          await sendPhotoWithRetry(client, user.id, {
            url: randomPhoto?.path || randomPhoto,
          });
        },
        "time_video_fallback"
      );
    });
  }
}


    // 📖 التفسير (موحد)
    else if (time_tafseer.includes(time)) {
      console.log("📚 Preparing unified tafseer...");
      const tafseerUsers = GetAllUsers.filter((u) => isSubscribed(u, "tafseer"));
      const TFSMouaser = await tafseerMouaser(
        path.join(__dirname, "./tafseerMouaser.jpeg")
      ).catch((e) => console.log(e));

      if (!TFSMouaser?.buffer) {
        console.warn("⚠️ Failed to generate tafseer image, skipping broadcast.");
        return;
      }

      let message = `ـ ❁ …\n\n\nسورة <b>${TFSMouaser?.sura}</b> الآية: ${TFSMouaser?.ayahID}\n\n`;
      message += `<b>${TFSMouaser?.ayah}</b>\n\n${TFSMouaser?.tafseer}`;
      const tafseerMarkup = TFSMouaser?.suraID && TFSMouaser?.ayahID
        ? {
            inline_keyboard: [
              [
                { text: "⭐ حفظ الآية", callback_data: `fav_ayah_${TFSMouaser.suraID}_${TFSMouaser.ayahID}` },
                { text: "🎨 تصميم بطاقة", callback_data: `card_from_${TFSMouaser.suraID}_${TFSMouaser.ayahID}` },
              ],
            ],
          }
        : undefined;
      await safeBroadcast("time_tafseer", async () => {
        await broadcastOptimized(
          client,
          tafseerUsers,
          async (user) => {
            await sendPhotoWithRetry(
              client,
              user.id,
              { source: TFSMouaser?.buffer },
              message,
              tafseerMarkup
            );
          },
          "time_tafseer"
        );
      });
    }

    // 🗓️ التقويم الهجري (موحد)
    else if (time_Hijri.includes(time)) {
      console.log("📅 Preparing Hijri calendar...");
      const hijriUsers = GetAllUsers.filter((u) => isSubscribed(u, "hijri"));
      const Hijri_ = await Hijri(path.join(__dirname, "./Hijri.jpeg")).catch(
        (e) => console.log(e)
      );

      if (!Hijri_?.buffer) {
        console.warn("⚠️ Failed to generate Hijri image, skipping broadcast.");
        return;
      }

      let message = "#التقويم_الهجري 📅\n\n";
      message += `#${Hijri_?.today} | #${Hijri_.todayEn}\n`;
      message += `التاريخ الهجري: ${Hijri_?.Hijri}\n`;
      message += `التاريخ الميلادي: ${Hijri_?.Gregorian}\n\n`;
      message += `سورة ${Hijri_?.surah} | ${Hijri_?.title}\n\n${Hijri_?.body}`;

      // 🔧 إصلاح وسوم <br> قبل الإرسال
      message = message.replace(/<br\s*\/?>/gi, "\n");

      await safeBroadcast("time_Hijri", async () => {
        await broadcastOptimized(
          client,
          hijriUsers,
          async (user) => {
            await sendPhotoWithRetry(
              client,
              user.id,
              { source: Hijri_?.buffer },
              message
            );
          },
          "time_Hijri"
        );
      });
    }

    // 🎧 تلاوة القرآن (موحد)
    else if (time_quran.includes(time)) {
      console.log("🎧 Preparing unified Quran recitation...");
      const quranUsers = GetAllUsers.filter((u) => isSubscribed(u, "quran"));
      const mp3quran = fs.readJsonSync(
        path.join(__dirname, "./files/json/mp3quran.json")
      );

      let random,
        mp3quranRandom,
        FileSizeNum = 0,
        FileSizeText = "0 MB";
      let attempts = 0;

      // 🔁 اختيار تلاوة مناسبة (أقل من 10MB فقط)
      while (attempts < 30) {
        attempts++;
        random = mp3quran[Math.floor(Math.random() * mp3quran.length)];
        mp3quranRandom =
          random?.audio[Math.floor(Math.random() * random?.audio.length)];

        const FileSize = await getFileSize(mp3quranRandom?.link);
        FileSizeText = FileSize;
        FileSizeNum = parseFloat(FileSize);

        console.log(
          `🔁 محاولة ${attempts}: ${random?.name} - ${mp3quranRandom?.name} (${FileSizeText})`
        );

        if (!isNaN(FileSizeNum) && FileSizeNum <= 10) break;
      }

      if (isNaN(FileSizeNum) || FileSizeNum >= 10) {
        console.warn("⚠️ لم يتم العثور على تلاوة أقل من 10MB بعد عدة محاولات.");
        return;
      }

      console.log(
        `🎙️ Selected: ${random?.name} - ${mp3quranRandom?.name} (${FileSizeText})`
      );

      let message = `▪️ <b>القارئ:</b> ${random?.name}\n`;
      message += `▪️ <b>الرواية:</b> ${random?.rewaya}\n`;
      message += `▪️ <b>السورة:</b> ${mp3quranRandom?.name} | ${mp3quranRandom?.translation}\n`;
      message += `▪️ <b>مكان النزول:</b> ${mp3quranRandom?.descent} | ${mp3quranRandom?.descent_english}`;
      await safeBroadcast("time_quran", async () => {
        await broadcastOptimized(
          client,
          quranUsers,
          async (user) => {
            await sendAudioWithRetry(
              client,
              user.id,
              { url: mp3quranRandom?.link },
              message
            );
          },
          `time_quran`
        );
      });
    }

    // 💬 الاقتباس اليومي (8:00 PM)
    else if (time_quote.includes(time)) {
      console.log("💬 Preparing daily quote from API...");
      const quoteUsers = GetAllUsers.filter((u) => isSubscribed(u, "quote"));
      const photos = fs.readJsonSync(
        path.join(__dirname, "./files/json/photo.json")
      );

      try {
        const apiResponse = await axios.get(
          "https://post.walid-fekry.com/post_quotes.php?mode=random",
          { timeout: 10000 }
        );

        const rawTitle = apiResponse.data?.post?.[0]?.title;
        const title = typeof rawTitle === "string" ? rawTitle.trim() : "";

        if (!title) {
          throw new Error("No quote title returned from API");
        }

        const quoteMessage = `${escapeHtml(title)}\n\n#بوت_مكتبتي | @maktbti_bot`;
        const quoteMarkup = {
          inline_keyboard: [[{ text: "🎨 صمّم بطاقة إسلامية", callback_data: "card_studio" }]],
        };

        await safeBroadcast("time_quote", async () => {
          await broadcastOptimized(
            client,
            quoteUsers,
            async (user) => {
              await sendMediaWithRetry(client, user.id, quoteMessage, "sendMessage", undefined, 1, quoteMarkup);
            },
            "time_quote"
          );
        });
      } catch (err) {
        console.error("❌ Quote API failed, falling back to photo:", err.message);

        const randomPhoto = photos[Math.floor(Math.random() * photos.length)];

        await safeBroadcast("time_quote_fallback", async () => {
          await broadcastOptimized(
            client,
            quoteUsers,
            async (user) => {
              await sendPhotoWithRetry(client, user.id, {
                url: randomPhoto?.path || randomPhoto,
              });
            },
            "time_quote_fallback"
          );
        });
      }
    }
    } catch (err) {
      console.error("❌ Scheduled tick error:", err?.message || err);
    }
  }, 60000);
}
