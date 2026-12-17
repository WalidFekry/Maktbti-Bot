import fs from "fs-extra";
import path from "path";
import moment from "moment-hijri";
import get_database_telegram from "./get_database_telegram.js";
import tafseerMouaser from "./tafseerMouaser/index.js";
import Hijri from "./Hijri/index.js";
import error_handling from "./error_handling.js";
import axios from "axios";
import { sleep, isDeadChatError } from "./broadcastUtils.js";
import { sharedBroadcastQueue, appendBroadcastHistory } from "./broadcastEngine.js";
import { isSubscribed, shouldDeliverNotification } from "../button/notification_settings.js";
import { removeDeadChat } from "./database_telegram.js";
import escapeHtml from "./escapeHtml.js";
import { nextRotatedIndex, claimSeasonKey, getEffectiveSchedules } from "./schedulerState.js";
import { getTodaySeasonalCampaign } from "./seasonalCampaigns.js";
import { hadiths as allHadiths } from "./hadithStore.js";
import { getTomorrowFastingReminder, getHijriParts } from "./smartCalendar.js";
import { getCityByKey, computePrayerSchedule } from "../button/prayer_times.js";
import { gharibList, fiqhList, ethicsList, sunnahList, kinshipList } from "../button/islamic_learning.js";
import { stories as allStories } from "../button/stories.js";
import { Names_Of_Allah, buildNameDevotionText } from "../button/Names_Of_Allah.js";
import { getTodayMission, buildWeeklyDigestMessage } from "../button/daily_mission.js";
import { prepareDailyQuizPayload, registerExternalQuizPoll } from "../button/question.js";
import { DEFAULT_ADMIN_ID } from "./auth.js";

const ADMIN_ID = DEFAULT_ADMIN_ID;
const MEDIA_CACHE_PATH = path.join(path.resolve(), "./database/_media_cache.json");
const MAX_MEDIA_CACHE_ENTRIES = 2000;

// إعدادات البث المتوازن (أقل من حد تليجرام 30 رسالة/ثانية بهامش أمان)
const WAVE_SIZE = 25;
const WAVE_INTERVAL_MS = 1050;

// ✅ كاش file_id للميديا (الصوت/الصور/الفيديو) لتفادي إعادة الرفع
let mediaCacheMem = null;

function loadMediaCache() {
  if (mediaCacheMem) return mediaCacheMem;
  try {
    if (fs.existsSync(MEDIA_CACHE_PATH)) {
      mediaCacheMem = fs.readJsonSync(MEDIA_CACHE_PATH) || {};
      return mediaCacheMem;
    }
  } catch {
    // ignore corrupt cache
  }
  mediaCacheMem = {};
  return mediaCacheMem;
}

function saveMediaCache(cache) {
  try {
    const keys = Object.keys(cache);
    if (keys.length > MAX_MEDIA_CACHE_ENTRIES) {
      for (const k of keys.slice(0, keys.length - MAX_MEDIA_CACHE_ENTRIES)) {
        delete cache[k];
      }
    }
    fs.ensureDirSync(path.dirname(MEDIA_CACHE_PATH));
    fs.writeJsonSync(MEDIA_CACHE_PATH, cache, { spaces: "\t" });
  } catch (err) {
    console.warn("⚠️ Failed to persist media cache:", err.message);
  }
}

function extractFileIdFromSent(sent, method) {
  if (!sent) return null;
  if (method === "sendPhoto") {
    const photos = sent.photo;
    return Array.isArray(photos) && photos.length ? photos[photos.length - 1]?.file_id : null;
  }
  if (method === "sendVideo") return sent.video?.file_id || sent.document?.file_id || null;
  if (method === "sendAudio") return sent.audio?.file_id || sent.document?.file_id || null;
  return null;
}

/**
 * يرفع الميديا مرة واحدة فقط لشات الأدمن (كمعاينة) ويستخرج file_id لإرساله لجميع المستخدمين.
 * يدعم الكاش للروابط لتسريع الإرسال وتوفير الباندويث مع التحقق من صلاحية file_id قبل البث.
 */
async function uploadMediaForBroadcast(client, method, media, { caption, replyMarkup, cacheKey } = {}) {
  const extra = {};
  if (caption) {
    extra.caption = caption;
    extra.parse_mode = "HTML";
  }
  if (replyMarkup) {
    extra.reply_markup = replyMarkup;
  }

  const cache = cacheKey ? loadMediaCache() : null;
  const cachedFileId = cacheKey ? cache[cacheKey] : null;

  if (cachedFileId) {
    try {
      await client.telegram[method](ADMIN_ID, cachedFileId, extra);
      return cachedFileId;
    } catch (err) {
      console.warn(`⚠️ Cached file_id invalid for ${cacheKey}, re-uploading:`, err.message);
      delete cache[cacheKey];
    }
  }

  const sent = await client.telegram[method](ADMIN_ID, media, extra);
  const fileId = extractFileIdFromSent(sent, method);
  if (!fileId) {
    throw new Error(`file_id not returned from ${method}`);
  }

  if (cacheKey && cache) {
    cache[cacheKey] = fileId;
    saveMediaCache(cache);
  }

  return fileId;
}

// ✅ تقصير الكابشن بأمان لحد تليجرام (1024 حرف) دون كسر وسوم HTML
function safeTruncateCaption(text, maxLen = 1024) {
  if (!text || text.length <= maxLen) return text;
  const plain = text.replace(/<[^>]+>/g, "");
  return `${plain.slice(0, maxLen - 3)}...`;
}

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
    const size = Number(response.headers["content-length"]);
    if (!size || Number.isNaN(size)) return 0;
    return Number((size / (1024 * 1024)).toFixed(2));
  } catch {
    return 0;
  }
}

// ✅ دوال الإرسال مع Retry محسّنة وإرجاع حالة دقيقة ("sent" | "skipped" | "failed")
async function sendMediaWithRetry(
  client,
  chatId,
  media,
  method,
  caption,
  attempt = 1,
  replyMarkup = undefined,
  rateLimitState = null
) {
  try {
    const extra = method === "sendMessage"
      ? { parse_mode: "HTML" }
      : caption
        ? { parse_mode: "HTML", caption }
        : {};
    if (replyMarkup) extra.reply_markup = replyMarkup;
    await client.telegram[method](chatId, media, extra);
    return "sent";
  } catch (error) {
    const desc = error.response?.description || "";
    const code = error.response?.error_code;

    // 🔁 التعامل مع Rate Limit مع إيقاف جماعي للموجات القادمة
    if ((code === 429 || desc.includes("Too Many Requests")) && attempt < 5) {
      const retryAfterSec = error.response?.parameters?.retry_after || 5;
      const waitMs = (retryAfterSec + 1) * 1000;
      if (rateLimitState) {
        rateLimitState.pauseUntil = Math.max(rateLimitState.pauseUntil, Date.now() + waitMs);
      }
      console.warn(`⚠️ Rate limit hit (${chatId}). Pausing ${retryAfterSec + 1}s...`);
      await sleep(waitMs);
      return sendMediaWithRetry(
        client,
        chatId,
        media,
        method,
        caption,
        attempt + 1,
        replyMarkup,
        rateLimitState
      );
    }

    // ⏳ إعادة المحاولة لو Timeout أو خطأ شبكة مؤقت
    if ((code === 504 || code === 502 || desc.includes("Timeout") || error.code === "ETIMEDOUT" || error.code === "ECONNRESET") && attempt < 5) {
      console.log(`⏳ Timeout/network error for ${chatId}... retrying in 3s`);
      await sleep(3000);
      return sendMediaWithRetry(
        client,
        chatId,
        media,
        method,
        caption,
        attempt + 1,
        replyMarkup,
        rateLimitState
      );
    }

    // 🚫 حذف وتجاهل الحسابات المحذوفة أو التي حظرت/طردت البوت أو القنوات بدون صلاحية نشر
    if (isDeadChatError(desc)) {
      removeDeadChat(chatId);
      return "skipped";
    }

    // 📦 أي خطأ تاني نبعته لـ error_handling
    await error_handling(error, client);
    return "failed";
  }
}

async function sendPollWithRetry(client, user, quizData, markup, attempt = 1, rateLimitState = null, forceAnonymous = false) {
  try {
    const isAnonymous = forceAnonymous || user.type === "channel";
    const sent = await client.telegram.sendPoll(user.id, quizData.Qimg.question, quizData.options, {
      is_anonymous: isAnonymous,
      allows_multiple_answers: false,
      correct_option_id: quizData.correctOptionId,
      type: "quiz",
      explanation: `الإجابة الصحيحة ✔️: ${quizData.Qimg.correctAnswer.answer}`.slice(0, 200),
      reply_markup: markup,
    });
    if (!isAnonymous && sent?.poll?.id) registerExternalQuizPoll(sent.poll.id, quizData.correctOptionId);
    return "sent";
  } catch (err) {
    const desc = err?.response?.description || "";
    const code = err?.response?.error_code;

    if (desc.includes("non-anonymous polls can't be sent to channel chats") && !forceAnonymous) {
      return sendPollWithRetry(client, user, quizData, markup, attempt, rateLimitState, true);
    }

    if ((code === 429 || desc.includes("Too Many Requests")) && attempt < 5) {
      const retryAfterSec = err.response?.parameters?.retry_after || 5;
      const waitMs = (retryAfterSec + 1) * 1000;
      if (rateLimitState) {
        rateLimitState.pauseUntil = Math.max(rateLimitState.pauseUntil, Date.now() + waitMs);
      }
      await sleep(waitMs);
      return sendPollWithRetry(client, user, quizData, markup, attempt + 1, rateLimitState, forceAnonymous);
    }

    if ((code === 504 || code === 502 || desc.includes("Timeout") || err.code === "ETIMEDOUT" || err.code === "ECONNRESET") && attempt < 5) {
      await sleep(3000);
      return sendPollWithRetry(client, user, quizData, markup, attempt + 1, rateLimitState, forceAnonymous);
    }

    if (isDeadChatError(desc)) {
      removeDeadChat(user.id);
      return "skipped";
    }

    await error_handling(err, client);
    return "failed";
  }
}

const sendPhotoWithRetry = (client, id, photo, caption, replyMarkup, rateLimitState) =>
  sendMediaWithRetry(client, id, photo, "sendPhoto", caption, 1, replyMarkup, rateLimitState);

const sendVideoWithRetry = (client, id, video, caption, replyMarkup, rateLimitState) =>
  sendMediaWithRetry(client, id, video, "sendVideo", caption, 1, replyMarkup, rateLimitState);

const sendAudioWithRetry = (client, id, audio, caption, replyMarkup, rateLimitState) =>
  sendMediaWithRetry(client, id, audio, "sendAudio", caption, 1, replyMarkup, rateLimitState);

// ✅ نظام الإرسال المجمع المحسّن بمعدل ثابت وآمن (~23 رسالة/ثانية) مع إيقاف جماعي عند 429
async function broadcastOptimized(client, users, fn, label = "event") {
  let success = 0;
  let skipped = 0;
  let failed = 0;
  const rateLimitState = { pauseUntil: 0 };

  const startTime = new Date();
  const totalWaves = Math.ceil(users.length / WAVE_SIZE);

  console.log("\n═════════════════════════════════════════");
  console.log(`🚀 Starting broadcast: ${label}`);
  console.log(`👥 Targets: ${users.length} | Waves: ${totalWaves} (${WAVE_SIZE}/wave)`);
  console.log("═════════════════════════════════════════\n");

  for (let i = 0; i < users.length; i += WAVE_SIZE) {
    // احترام أي إيقاف جماعي ناتج عن 429
    const now = Date.now();
    if (rateLimitState.pauseUntil > now) {
      await sleep(rateLimitState.pauseUntil - now);
    }

    const waveStart = Date.now();
    const wave = users.slice(i, i + WAVE_SIZE);
    const waveNum = Math.floor(i / WAVE_SIZE) + 1;

    await Promise.allSettled(
      wave.map(async (u) => {
        try {
          const status = await fn(u, rateLimitState);
          if (status === "skipped") skipped++;
          else if (status === "failed") failed++;
          else success++;
        } catch (err) {
          failed++;
          await error_handling(err, client);
        }
      })
    );

    if (waveNum % 20 === 0 || waveNum === totalWaves) {
      console.log(
        `📦 [${label}] Wave ${waveNum}/${totalWaves} | ✅ ${success} | 🚫 ${skipped} | ❌ ${failed}`
      );
    }

    // ضبط معدل الإرسال لعدم تجاوز حد تليجرام
    if (i + WAVE_SIZE < users.length) {
      const elapsed = Date.now() - waveStart;
      const waitMs = Math.max(0, WAVE_INTERVAL_MS - elapsed);
      if (waitMs > 0) await sleep(waitMs);
    }
  }

  const endTime = new Date();
  const totalSeconds = Math.max(1, Math.floor((endTime - startTime) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const avgRate = (users.length / totalSeconds).toFixed(1);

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
    `🚫 محذوف/محظور: ${skipped}\n` +
    `❌ فشل: ${failed}\n` +
    `👥 المستهدفين: ${users.length}\n` +
    `⚡ السرعة: ${avgRate} رسالة/ث\n` +
    `🕒 المدة: ${durationText}\n` +
    `🕓 البداية: ${startText}\n` +
    `🕔 النهاية: ${endText}`;

  console.log("\n═════════════════════════════════════════");
  console.log(`🏁 Finished ${label}`);
  console.log(`✅ Sent: ${success} | 🚫 Skipped: ${skipped} | ❌ Failed: ${failed}`);
  console.log(`🕒 Duration: ${durationText} (${avgRate} msg/s)`);
  console.log("═════════════════════════════════════════\n");

  appendBroadcastHistory({
    id: `sched_${Date.now().toString(36)}`,
    label,
    type: "scheduled",
    total: users.length,
    sent: success,
    skipped,
    failed,
    status: "done",
    startedAt: startTime.toISOString(),
    finishedAt: endTime.toISOString(),
    durationSec: totalSeconds,
    preview: `بث مجدول (${label})`,
  });

  try {
    await client.telegram.sendMessage(ADMIN_ID, summary, {
      parse_mode: "HTML",
    });
  } catch (err) {
    console.log("⚠️ فشل إرسال إشعار الإدارة:", err.message);
  }
}

// 🧠 نظام انتظار موحّد للإرسال (مشترك مع الداشبورد وأوامر الأدمن)
const safeBroadcast = sharedBroadcastQueue;

// ✅ الجدولة الأساسية
export default async function scheduling_messages(client) {
  let lastMinuteKey = "";

  // فحص كل 20 ثانية مع منع التكرار داخل نفس الدقيقة لضمان عدم تفويت أي دقيقة بسبب تأخير المؤقت
  return setInterval(async () => {
    try {
      const __dirname = path.resolve();
      const minuteKey = moment().locale("en-EN").format("YYYY-MM-DD HH:mm");
      if (minuteKey === lastMinuteKey) return;
      lastMinuteKey = minuteKey;

      const time = moment().locale("en-EN").format("LT");
      const nowDate = new Date();

      // قراءة الإعدادات الفعّالة للمواعيد (تدعم التعديل والتعطيل الفوري من الداشبورد)
      const activeSchedules = getEffectiveSchedules();
      const timeMap = Object.fromEntries(
        activeSchedules.map((s) => [s.key, s.enabled ? [s.time] : []])
      );
      const time_Hijri = timeMap.time_Hijri;
      const time_quran = timeMap.time_quran;
      const time_adhkar_morning = timeMap.time_adhkar_morning;
      const time_video = timeMap.time_video;
      const time_friday = timeMap.time_friday;
      const time_zakat_check = timeMap.time_zakat_check;
      const time_seasonal = timeMap.time_seasonal;
      const time_hadith = timeMap.time_hadith;
      const time_daily_series = timeMap.time_daily_series;
      const time_photo = timeMap.time_photo;
      const time_daily_quiz = timeMap.time_daily_quiz;
      const time_tafseer = timeMap.time_tafseer;
      const time_friday_maghrib = timeMap.time_friday_maghrib;
      const time_adhkar_evening = timeMap.time_adhkar_evening;
      const time_story = timeMap.time_story;
      const time_khatma = timeMap.time_khatma;
      const time_thursday_night = timeMap.time_thursday_night;
      const time_quote = timeMap.time_quote;
      const time_fasting_eve = timeMap.time_fasting_eve;
      const time_weekly_digest = timeMap.time_weekly_digest;

      const hasFixedEvent = activeSchedules.some((s) => s.enabled && s.time === time);

      // قراءة كاملة وطازجة فقط عند وجود حدث مجدول؛ غير ذلك استخدام كاش لمدة 10 دقائق للتحقق من تذكيرات المدن
      const GetAllUsers = await get_database_telegram("all", {
        maxAgeMs: hasFixedEvent ? 0 : 10 * 60 * 1000,
      });

      if (hasFixedEvent) {
        console.log(`⏰ Scheduled Time: ${time} | Users: ${GetAllUsers.length}`);
      }

      // ⏰ تذكيرات السنن المؤقتة حسب مدينة المستخدم (الضحى • الوتر • ثلث الليل الأخير — للمشتركين اختيارياً فقط)
      try {
        const cityOptInUsers = GetAllUsers.filter(
          (u) => u?.prayerCity && (isSubscribed(u, "sunnah_times") || isSubscribed(u, "qiyam"))
        );
        if (cityOptInUsers.length > 0) {
          const byCity = new Map();
          for (const u of cityOptInUsers) {
            if (!byCity.has(u.prayerCity)) byCity.set(u.prayerCity, []);
            byCity.get(u.prayerCity).push(u);
          }
          const todayKey = nowDate.toISOString().slice(0, 10);
          const nowMs = nowDate.getTime();
          for (const [cityKey, usersInCity] of byCity.entries()) {
            const city = getCityByKey(cityKey);
            if (!city) continue;
            const sched = computePrayerSchedule(city, nowDate);
            const ishaMs = sched?.raw?.pt?.isha?.getTime();
            const duhaMs = sched?.raw?.duhaStart?.getTime();
            const qiyamMs = sched?.raw?.sunnah?.lastThirdOfTheNight?.getTime();
            const witrMs = Number.isFinite(ishaMs) ? ishaMs + 30 * 60 * 1000 : NaN;
            const events = [
              {
                topic: "sunnah_times",
                evKey: `duha_${todayKey}_${cityKey}`,
                targetMs: duhaMs,
                msg: `☀️ <b>تذكير بصلاة الضحى (${city.name})</b>\n\nدخل وقت صلاة الأوابين الآن (حتى ${sched.duhaEnd})؛ ركعتان تجزئان عن صدقة 360 مفصلاً في جسدك 🌿\n\n#بوت_مكتبتي | @maktbti_bot`,
                bypassQuiet: false,
              },
              {
                topic: "sunnah_times",
                evKey: `witr_${todayKey}_${cityKey}`,
                targetMs: witrMs,
                msg: `🌙 <b>تذكير بالوتر وأذكار النوم (${city.name})</b>\n\nلا تنم قبل أن توتر ولو بركعة واحدة وتقرأ أذكار النوم وسورة الملك 🌿\n\n#بوت_مكتبتي | @maktbti_bot`,
                bypassQuiet: false,
              },
              {
                topic: "qiyam",
                evKey: `qiyam_${todayKey}_${cityKey}`,
                targetMs: qiyamMs,
                msg: `🌠 <b>بداية الثلث الأخير من الليل (${city.name})</b>\n\nينزل ربنا تبارك وتعالى إلى السماء الدنيا حين يبقى ثلث الليل الآخر فيقول: «من يدعوني فأستجيب له» (متفق عليه). اغتنم لحظات السحر بالدعاء والاستغفار 🌿\n\n#بوت_مكتبتي | @maktbti_bot`,
                bypassQuiet: true,
              },
            ];

            for (const ev of events) {
              if (Number.isFinite(ev.targetMs) && Math.abs(nowMs - ev.targetMs) < 60000 && claimSeasonKey(ev.evKey)) {
                const targets = usersInCity.filter((u) =>
                  shouldDeliverNotification(u, ev.topic, { now: nowDate, bypassQuiet: ev.bypassQuiet })
                );
                if (targets.length > 0) {
                  await safeBroadcast(ev.evKey, async () => {
                    await broadcastOptimized(
                      client,
                      targets,
                      (user, rl) => sendMediaWithRetry(client, user.id, ev.msg, "sendMessage", undefined, 1, undefined, rl),
                      ev.evKey
                    );
                  });
                }
              }
            }
          }
        }
      } catch (cityErr) {
        console.error("❌ City SunnahTimes tick error:", cityErr?.message || cityErr);
      }

      if (!hasFixedEvent) return;

      // 🕌 سنن يوم الجمعة (الجمعة 9:00 AM)
      if (moment().day() === 5 && time_friday.includes(time)) {
        console.log("🕌 Starting Friday Sunan broadcast...");
        const fridayUsers = GetAllUsers.filter((u) => shouldDeliverNotification(u, "friday", { now: nowDate }));
        const mp3quran = await fs.readJson(path.join(__dirname, "./files/json/mp3quran.json"));
        const randomReader = mp3quran[Math.floor(Math.random() * mp3quran.length)];
        const kahf = randomReader?.audio?.find((a) => String(a.id) === "18");

        let fridayMessage =
          "🕌 <b>جمعة مباركة – تذكير بسنن يوم الجمعة</b>\n\n" +
          "1️⃣ <b>قراءة سورة الكهف:</b> «مَنْ قَرَأَ سُورَةَ الكَهْفِ فِي يَوْمِ الجُمُعَةِ أَضَاءَ لَهُ مِنَ النُّورِ مَا بَيْنَ الجُمُعَتَيْنِ».\n" +
          "2️⃣ <b>الإكثار من الصلاة على النبي ﷺ:</b> اللهم صلِّ وسلِّم على نبينا محمد.\n" +
          "3️⃣ <b>الغُسل والتطيّب والتبكير لصلاة الجمعة.</b>\n" +
          "4️⃣ <b>تحرّي ساعة الاستجابة</b> آخر ساعة بعد العصر قبل المغرب.\n";

        if (kahf?.link) {
          fridayMessage += `\n🎧 <b>استمع لسورة الكهف</b> بصوت القارئ ${escapeHtml(randomReader.name)}:\n${kahf.link}`;
        }

        const fridayMarkup = {
          inline_keyboard: [[{ text: "📖 قراءة سورة الكهف", callback_data: "qread_p_18_1" }]],
        };

        await safeBroadcast("time_friday", async () => {
          await broadcastOptimized(
            client,
            fridayUsers,
            (user, rl) => sendMediaWithRetry(client, user.id, fridayMessage, "sendMessage", undefined, 1, fridayMarkup, rl),
            "time_friday"
          );
        });
      }

      // 🌇 تذكير ساعة الاستجابة قبل مغرب الجمعة (4:30 PM)
      if (moment().day() === 5 && time_friday_maghrib.includes(time)) {
        const fridayUsers = GetAllUsers.filter((u) => shouldDeliverNotification(u, "friday", { now: nowDate }));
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
            (user, rl) => sendMediaWithRetry(client, user.id, msg, "sendMessage", undefined, 1, markup, rl),
            "time_friday_maghrib"
          );
        });
      }

      // ☀️ أذكار الصباح (6:30 AM)
      if (time_adhkar_morning.includes(time)) {
        const adhkarUsers = GetAllUsers.filter((u) => shouldDeliverNotification(u, "adhkar", { now: nowDate }));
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
            (user, rl) => sendMediaWithRetry(client, user.id, msg, "sendMessage", undefined, 1, markup, rl),
            "time_adhkar_morning"
          );
        });
      }

      // 🌙 أذكار المساء (5:00 PM)
      if (time_adhkar_evening.includes(time)) {
        const adhkarUsers = GetAllUsers.filter((u) => shouldDeliverNotification(u, "adhkar", { now: nowDate }));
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
            (user, rl) => sendMediaWithRetry(client, user.id, msg, "sendMessage", undefined, 1, markup, rl),
            "time_adhkar_evening"
          );
        });
      }

      // 💰 تذكير حَول الزكاة الشخصي (9:30 AM)
      if (time_zakat_check.includes(time)) {
        const zakatUsers = GetAllUsers.filter((u) => u?.zakatAnniversary?.iMonth && u?.zakatAnniversary?.iDay);
        if (zakatUsers.length > 0) {
          const zakatTargets = [];
          for (const u of zakatUsers) {
            const offset = Number.isInteger(u.hijriOffset) ? u.hijriOffset : null;
            const todayH = getHijriParts(offset);
            const in7DaysH = getHijriParts(offset, moment().add(7, "days"));
            const z = u.zakatAnniversary;
            const isExact = todayH.hMonth === z.iMonth && todayH.hDay === z.iDay;
            const isBefore7 = in7DaysH.hMonth === z.iMonth && in7DaysH.hDay === z.iDay;

            if ((isExact || isBefore7) && claimSeasonKey(`zakat_${u.id}_${todayH.hYear}_${isExact ? "day" : "pre7"}`)) {
              const msg = isExact
                ? `💰 <b>تذكير: اليوم موعد حَول زكاتك السنوي (${z.iDay}/${z.iMonth} هـ)</b>\n\nيمكنك استخدام <b>حاسبة الزكاة الشرعية</b> الآن لحساب مقدار زكاتك بسهولة 🌿`
                : `💰 <b>تذكير مبكر: بعد 7 أيام يحل موعد حَول زكاتك السنوي (${z.iDay}/${z.iMonth} هـ)</b>\n\nاستعد لحساب أموالك وإخراج زكاتها في وقتها بارك الله لك في رزقك 🌿`;
              zakatTargets.push({ id: u.id, msg });
            }
          }

          if (zakatTargets.length > 0) {
            const markup = { inline_keyboard: [[{ text: "💰 فتح حاسبة الزكاة", callback_data: "zakat" }]] };
            await safeBroadcast("time_zakat_check", async () => {
              await broadcastOptimized(
                client,
                zakatTargets,
                (item, rl) => sendMediaWithRetry(client, item.id, item.msg, "sendMessage", undefined, 1, markup, rl),
                "time_zakat_check"
              );
            });
          }
        }
      }

      // 🌙 حملات المواسم والمناسبات الإسلامية التلقائية (10:00 AM)
      if (time_seasonal.includes(time)) {
        const campaign = getTodaySeasonalCampaign();
        if (campaign && claimSeasonKey(campaign.key)) {
          const seasonalUsers = GetAllUsers.filter((u) => shouldDeliverNotification(u, "seasonal", { now: nowDate }));
          const markup = {
            inline_keyboard: [[{ text: "🎉 بطاقات التهنئة والمناسبات", callback_data: "greeting_cards" }]],
          };
          await safeBroadcast(`seasonal_${campaign.key}`, async () => {
            await broadcastOptimized(
              client,
              seasonalUsers,
              (user, rl) => sendMediaWithRetry(client, user.id, campaign.message, "sendMessage", undefined, 1, markup, rl),
              `seasonal_${campaign.key}`
            );
          });
        }
      }

      // 📜 حديث يومي من مكتبة الأحاديث الصحيحة بدون تكرار (10:30 AM)
      if (time_hadith.includes(time)) {
        const hadithUsers = GetAllUsers.filter((u) => shouldDeliverNotification(u, "hadith", { now: nowDate }));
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
              (user, rl) => sendMediaWithRetry(client, user.id, msg, "sendMessage", undefined, 1, markup, rl),
              "time_hadith"
            );
          });
        }
      }

      // 🌱 السلسلة العلمية والعبادية اليومية المتجددة بدون تكرار (11:30 AM)
      if (time_daily_series.includes(time)) {
        const seriesUsers = GetAllUsers.filter((u) => shouldDeliverNotification(u, "daily_series", { now: nowDate }));
        if (seriesUsers.length > 0) {
          const dow = moment().day(); // 0=Sun..6=Sat
          let msg = "";
          let markup;

          if (dow === 6) {
            const g = gharibList[nextRotatedIndex("gharib", gharibList.length)];
            msg =
              `<b>📖 غريب القرآن اليوم</b>\n\n` +
              `🔤 <b>الكلمة:</b> ${escapeHtml(g.word)}\n` +
              `📜 ${escapeHtml(g.ayah)} <i>[${escapeHtml(g.ref)}]</i>\n\n` +
              `✅ <b>المعنى:</b> ${escapeHtml(g.meaning)}\n📚 <i>${escapeHtml(g.source)}</i>\n\n#بوت_مكتبتي | @maktbti_bot`;
            markup = { inline_keyboard: [[{ text: "📖 اختبر نفسك في غريب القرآن", callback_data: "gharib_quran" }]] };
          } else if (dow === 0) {
            const s = sunnahList[nextRotatedIndex("daily_sunnah", sunnahList.length)];
            msg =
              `<b>🌱 سنة نبوية نُحييها اليوم</b>\n` +
              `<b>🏷️ ${escapeHtml(s.title)}</b>\n\n` +
              `${escapeHtml(s.text)}\n\n📚 <b>المصدر:</b> ${escapeHtml(s.source)}\n\n#بوت_مكتبتي | @maktbti_bot`;
            markup = { inline_keyboard: [[{ text: "🌱 المزيد من السنن النبوية", callback_data: "daily_sunnah" }]] };
          } else if (dow === 1) {
            const e = ethicsList[nextRotatedIndex("islamic_ethics", ethicsList.length)];
            msg =
              `<b>🌿 من أخلاق الإسلام العملية: ${escapeHtml(e.title)}</b>\n\n` +
              `📜 ${escapeHtml(e.hadith)}\n\n🎯 <b>تدريب اليوم:</b> ${escapeHtml(e.practice)}\n\n#بوت_مكتبتي | @maktbti_bot`;
            markup = { inline_keyboard: [[{ text: "🌿 تصفح سلسلة الأخلاق", callback_data: "islamic_ethics" }]] };
          } else if (dow === 2) {
            const idx = nextRotatedIndex("names_of_allah", Names_Of_Allah.length);
            msg = `${buildNameDevotionText(Names_Of_Allah[idx], idx)}\n\n#بوت_مكتبتي | @maktbti_bot`;
            markup = { inline_keyboard: [[{ text: "🌿 سلسلة أسماء الله الحسنى", callback_data: `name_study_${idx}` }]] };
          } else if (dow === 3) {
            const f = fiqhList[nextRotatedIndex("fiqh_cards", fiqhList.length)];
            msg =
              `<b>⚖️ الفقه الميسّر للحياة اليومية — ${escapeHtml(f.category)}</b>\n` +
              `<b>🏷️ ${escapeHtml(f.title)}</b>\n\n` +
              `${escapeHtml(f.ruling)}\n\n📚 <b>المصدر:</b> ${escapeHtml(f.source)}\n\n#بوت_مكتبتي | @maktbti_bot`;
            markup = { inline_keyboard: [[{ text: "⚖️ المزيد من الفقه الميسّر", callback_data: "fiqh_cards" }]] };
          } else if (dow === 4) {
            const k = kinshipList[nextRotatedIndex("kinship", kinshipList.length)];
            msg =
              `<b>🤝 تذكير الخميس: صلة الرحم والصدقة الخفية</b>\n` +
              `<b>🏷️ ${escapeHtml(k.title)}</b>\n\n` +
              `${escapeHtml(k.text)}\n\n📚 <b>الدليل:</b> ${escapeHtml(k.source)}\n\n#بوت_مكتبتي | @maktbti_bot`;
            markup = { inline_keyboard: [[{ text: "🤝 أفكار صلة الرحم والصدقة", callback_data: "kinship_deed" }]] };
          } else {
            const m = getTodayMission();
            msg =
              `<b>🎯 المهمة الإيمانية اليوم</b>\n\n` +
              `📌 <b>${escapeHtml(m.task)}</b>\n💡 ${escapeHtml(m.why)}\n\n#بوت_مكتبتي | @maktbti_bot`;
            markup = { inline_keyboard: [[{ text: "✅ سجّل إنجاز المهمة", callback_data: "daily_mission" }]] };
          }

          await safeBroadcast("time_daily_series", async () => {
            await broadcastOptimized(
              client,
              seriesUsers,
              (user, rl) => sendMediaWithRetry(client, user.id, msg, "sendMessage", undefined, 1, markup, rl),
              "time_daily_series"
            );
          });
        }
      }

      // ⁉️ تحدي السؤال الديني اليومي التفاعلي (2:00 PM)
      if (time_daily_quiz.includes(time)) {
        const quizUsers = GetAllUsers.filter((u) => shouldDeliverNotification(u, "daily_quiz", { now: nowDate }));
        if (quizUsers.length > 0) {
          const quizData = await prepareDailyQuizPayload().catch(() => null);
          if (quizData && quizData.Qimg.question.length < 250 && quizData.correctOptionId >= 0) {
            const markup = {
              inline_keyboard: [
                [
                  { text: "⁉️ سؤال آخر", callback_data: "question" },
                  { text: "🏆 لوحة المتصدرين", callback_data: "quiz_leaderboard" },
                ],
              ],
            };
            await safeBroadcast("time_daily_quiz", async () => {
              await broadcastOptimized(
                client,
                quizUsers,
                (user, rl) => sendPollWithRetry(client, user, quizData, markup, 1, rl),
                "time_daily_quiz"
              );
            });
          }
        }
      }

      // 🕌 ليلة الجمعة: الإكثار من الصلاة على النبي ﷺ (الخميس 7:30 PM)
      if (moment().day() === 4 && time_thursday_night.includes(time)) {
        const fridayUsers = GetAllUsers.filter((u) => shouldDeliverNotification(u, "friday", { now: nowDate }));
        if (fridayUsers.length > 0) {
          const msg =
            `🕌 <b>دخلت ليلة الجمعة المباركة</b>\n\n` +
            `قال النبي ﷺ: «أكثروا عليّ من الصلاة يوم الجمعة وليلة الجمعة، فمن صلى عليّ صلاة صلى الله عليه عشراً» (رواه البيهقي وحسّنه الألباني).\n\n` +
            `اللَّهُمَّ صَلِّ وَسَلِّمْ وَبَارِكْ عَلَى نَبِيِّنَا مُحَمَّدٍ ﷺ 🌿\n\n#بوت_مكتبتي | @maktbti_bot`;
          const markup = {
            inline_keyboard: [
              [
                { text: "💚 سبّح وصلِّ على النبي ﷺ", callback_data: "tasbeeh_pick_5" },
                { text: "🏆 تحدي الصحبة الصالحة", callback_data: "weekly_challenge" },
              ],
            ],
          };
          await safeBroadcast("time_thursday_night", async () => {
            await broadcastOptimized(
              client,
              fridayUsers,
              (user, rl) => sendMediaWithRetry(client, user.id, msg, "sendMessage", undefined, 1, markup, rl),
              "time_thursday_night"
            );
          });
        }
      }

      // 🌙 تذكير ليلة الصيام التطوعي الذكي (8:30 PM — الإثنين/الخميس/الأيام البيض/عرفة/عاشوراء/شوال مع منع أيام النهي)
      if (time_fasting_eve.includes(time)) {
        const reminder = getTomorrowFastingReminder();
        if (reminder && claimSeasonKey(reminder.key)) {
          const fastingUsers = GetAllUsers.filter((u) => shouldDeliverNotification(u, "fasting", { now: nowDate }));
          if (fastingUsers.length > 0) {
            const markup = {
              inline_keyboard: [
                [
                  { text: "🌙 نويت الصيام غداً", callback_data: "fasting_intend" },
                  { text: "📅 جدول الصيام القادم", callback_data: "fasting" },
                ],
              ],
            };
            await safeBroadcast(reminder.key, async () => {
              await broadcastOptimized(
                client,
                fastingUsers,
                (user, rl) => sendMediaWithRetry(client, user.id, reminder.message, "sendMessage", undefined, 1, markup, rl),
                reminder.key
              );
            });
          }
        }
      }

      // 📊 حصاد الأسبوع الإيماني الشخصي (الجمعة 8:45 PM — للمتفاعلين المشتركين فقط)
      if (moment().day() === 5 && time_weekly_digest.includes(time)) {
        const activeUsers = GetAllUsers.filter((u) => {
          if (u?.type !== "private") return false;
          if (!shouldDeliverNotification(u, "weekly_digest", { now: nowDate })) return false;
          return Boolean(
            u?.tasbeeh?.total ||
              u?.khatma?.currentStep ||
              u?.missions?.completedCount ||
              u?.worshipLog?.fullDays ||
              u?.fasting?.count ||
              u?.quizStats?.score ||
              u?.memorize?.memorizedCount
          );
        });
        if (activeUsers.length > 0) {
          const markup = {
            inline_keyboard: [
              [
                { text: "🎨 تصميم بطاقة إنجازي", callback_data: "weekly_achievement_card" },
                { text: "✅ دفتر العبادات", callback_data: "worship_checklist" },
              ],
            ],
          };
          await safeBroadcast("time_weekly_digest", async () => {
            await broadcastOptimized(
              client,
              activeUsers,
              (user, rl) => {
                const digestMsg = buildWeeklyDigestMessage(user);
                return sendMediaWithRetry(client, user.id, digestMsg, "sendMessage", undefined, 1, markup, rl);
              },
              "time_weekly_digest"
            );
          });
        }
      }

      // 📚 قصة وعبرة يومية بدون تكرار (6:30 PM)
      if (time_story.includes(time)) {
        const storyUsers = GetAllUsers.filter((u) => shouldDeliverNotification(u, "story", { now: nowDate }));
        const idx = nextRotatedIndex("story", allStories.length);
        const s = allStories[idx];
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
              (user, rl) => sendMediaWithRetry(client, user.id, msg, "sendMessage", undefined, 1, markup, rl),
              "time_story"
            );
          });
        }
      }

      // 🎯 تذكير ورد ختمة القرآن (7:00 PM - للمشتركين في الختمة فقط)
      if (time_khatma.includes(time)) {
        const khatmaUsers = GetAllUsers.filter(
          (u) => u?.khatma && shouldDeliverNotification(u, "khatma_reminder", { now: nowDate })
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
              (user, rl) => sendMediaWithRetry(client, user.id, msg, "sendMessage", undefined, 1, markup, rl),
              "time_khatma"
            );
          });
        }
      }

      // 📷 الصور (تدوير بدون تكرار + رفع مرة واحدة عبر file_id)
      if (time_photo.includes(time)) {
        console.log("🖼️ Starting photo broadcast...");
        const photoUsers = GetAllUsers.filter((u) => shouldDeliverNotification(u, "photo", { now: nowDate }));
        const photos = await fs.readJson(path.join(__dirname, "./files/json/photo.json"));
        const selected = photos[nextRotatedIndex("photo", photos.length)];
        const photoUrl = selected?.path || selected;

        try {
          const fileId = await uploadMediaForBroadcast(client, "sendPhoto", { url: photoUrl }, {
            cacheKey: `photo:${photoUrl}`,
          });
          await safeBroadcast("time_photo", async () => {
            await broadcastOptimized(
              client,
              photoUsers,
              (user, rl) => sendPhotoWithRetry(client, user.id, fileId, undefined, undefined, rl),
              "time_photo"
            );
          });
        } catch (err) {
          console.error("❌ Photo upload failed:", err.message);
        }
      }

      // 🎥 الفيديو (موحد من API + رفع مرة واحدة عبر file_id)
      if (time_video.includes(time)) {
        console.log("🎬 Preparing unified video from API (cached)...");
        const photos = await fs.readJson(path.join(__dirname, "./files/json/photo.json"));
        const videoUsers = GetAllUsers.filter((u) => shouldDeliverNotification(u, "video", { now: nowDate }));

        try {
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

          const valid = await isValidVideo(videoUrl);
          if (!valid) throw new Error("Invalid video");

          const fileId = await uploadMediaForBroadcast(client, "sendVideo", { url: videoUrl }, {
            cacheKey: `video:${videoUrl}`,
          });

          await safeBroadcast("time_video", async () => {
            await broadcastOptimized(
              client,
              videoUsers,
              (user, rl) => sendVideoWithRetry(client, user.id, fileId, undefined, undefined, rl),
              "time_video"
            );
          });
        } catch (err) {
          console.error("❌ Video API/upload failed, falling back to photo:", err.message);
          const randomPhoto = photos[Math.floor(Math.random() * photos.length)];
          const photoUrl = randomPhoto?.path || randomPhoto;

          try {
            const fallbackFileId = await uploadMediaForBroadcast(client, "sendPhoto", { url: photoUrl }, {
              cacheKey: `photo:${photoUrl}`,
            });
            await safeBroadcast("time_video_fallback", async () => {
              await broadcastOptimized(
                client,
                videoUsers,
                (user, rl) => sendPhotoWithRetry(client, user.id, fallbackFileId, undefined, undefined, rl),
                "time_video_fallback"
              );
            });
          } catch (fbErr) {
            console.error("❌ Video fallback photo failed:", fbErr.message);
          }
        }
      }

      // 📖 التفسير (موحد + رفع الصورة مرة واحدة عبر file_id)
      if (time_tafseer.includes(time)) {
        console.log("📚 Preparing unified tafseer...");
        const tafseerUsers = GetAllUsers.filter((u) => shouldDeliverNotification(u, "tafseer", { now: nowDate }));
        const TFSMouaser = await tafseerMouaser(
          path.join(__dirname, "./tafseerMouaser.jpeg")
        ).catch((e) => console.log(e));

        if (!TFSMouaser?.buffer) {
          console.warn("⚠️ Failed to generate tafseer image, skipping broadcast.");
        } else {
          let message = `ـ ❁ …\n\n\nسورة <b>${escapeHtml(TFSMouaser?.sura || "")}</b> الآية: ${TFSMouaser?.ayahID}\n\n`;
          message += `<b>${escapeHtml(TFSMouaser?.ayah || "")}</b>\n\n${escapeHtml(TFSMouaser?.tafseer || "")}`;
          message = safeTruncateCaption(message);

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

          try {
            const fileId = await uploadMediaForBroadcast(client, "sendPhoto", { source: TFSMouaser.buffer }, {
              caption: message,
              replyMarkup: tafseerMarkup,
            });
            await safeBroadcast("time_tafseer", async () => {
              await broadcastOptimized(
                client,
                tafseerUsers,
                (user, rl) => sendPhotoWithRetry(client, user.id, fileId, message, tafseerMarkup, rl),
                "time_tafseer"
              );
            });
          } catch (err) {
            console.error("❌ Tafseer image upload failed:", err.message);
          }
        }
      }

      // 🗓️ التقويم الهجري (موحد + رفع الصورة مرة واحدة عبر file_id)
      if (time_Hijri.includes(time)) {
        console.log("📅 Preparing Hijri calendar...");
        const hijriUsers = GetAllUsers.filter((u) => shouldDeliverNotification(u, "hijri", { now: nowDate }));
        const Hijri_ = await Hijri(path.join(__dirname, "./Hijri.jpeg")).catch(
          (e) => console.log(e)
        );

        if (!Hijri_?.buffer) {
          console.warn("⚠️ Failed to generate Hijri image, skipping broadcast.");
        } else {
          let message = "#التقويم_الهجري 📅\n\n";
          message += `#${Hijri_?.today} | #${Hijri_.todayEn}\n`;
          message += `التاريخ الهجري: ${Hijri_?.Hijri}\n`;
          message += `التاريخ الميلادي: ${Hijri_?.Gregorian}\n\n`;
          message += `سورة ${Hijri_?.surah} | ${Hijri_?.title}\n\n${Hijri_?.body}`;
          message = safeTruncateCaption(message.replace(/<br\s*\/?>/gi, "\n"));

          try {
            const fileId = await uploadMediaForBroadcast(client, "sendPhoto", { source: Hijri_.buffer }, {
              caption: message,
            });
            await safeBroadcast("time_Hijri", async () => {
              await broadcastOptimized(
                client,
                hijriUsers,
                (user, rl) => sendPhotoWithRetry(client, user.id, fileId, message, undefined, rl),
                "time_Hijri"
              );
            });
          } catch (err) {
            console.error("❌ Hijri image upload failed:", err.message);
          }
        }
      }

      // 🎧 تلاوة القرآن (موحد + رفع الصوت مرة واحدة عبر file_id مع كاش وإعادة اختيار عند الفشل)
      if (time_quran.includes(time)) {
        console.log("🎧 Preparing unified Quran recitation...");
        const quranUsers = GetAllUsers.filter((u) => shouldDeliverNotification(u, "quran", { now: nowDate }));
        const mp3quran = await fs.readJson(path.join(__dirname, "./files/json/mp3quran.json"));

        let uploadedFileId = null;
        let selectedCaption = "";

        for (let uploadTry = 1; uploadTry <= 3 && !uploadedFileId; uploadTry++) {
          let random = null;
          let mp3quranRandom = null;
          let fileSizeMB = 0;

          // 🔁 اختيار تلاوة صالحة (حجمها > 0 وأقل من أو يساوي 10MB)
          for (let attempts = 1; attempts <= 30; attempts++) {
            random = mp3quran[Math.floor(Math.random() * mp3quran.length)];
            mp3quranRandom = random?.audio?.[Math.floor(Math.random() * random.audio.length)];
            if (!mp3quranRandom?.link) continue;

            fileSizeMB = await getFileSize(mp3quranRandom.link);
            console.log(
              `🔁 محاولة ${attempts}: ${random?.name} - ${mp3quranRandom?.name} (${fileSizeMB} MB)`
            );

            if (fileSizeMB > 0 && fileSizeMB <= 10) break;
          }

          if (!mp3quranRandom?.link || fileSizeMB <= 0 || fileSizeMB > 10) {
            console.warn("⚠️ لم يتم العثور على تلاوة مناسبة (<= 10MB).");
            continue;
          }

          console.log(`🎙️ Selected: ${random?.name} - ${mp3quranRandom?.name} (${fileSizeMB} MB)`);

          let message = `▪️ <b>القارئ:</b> ${escapeHtml(random?.name || "")}\n`;
          message += `▪️ <b>الرواية:</b> ${escapeHtml(random?.rewaya || "")}\n`;
          message += `▪️ <b>السورة:</b> ${escapeHtml(mp3quranRandom?.name || "")} | ${escapeHtml(mp3quranRandom?.translation || "")}\n`;
          message += `▪️ <b>مكان النزول:</b> ${escapeHtml(mp3quranRandom?.descent || "")} | ${escapeHtml(mp3quranRandom?.descent_english || "")}`;
          message = safeTruncateCaption(message);

          try {
            uploadedFileId = await uploadMediaForBroadcast(client, "sendAudio", { url: mp3quranRandom.link }, {
              caption: message,
              cacheKey: `audio:${mp3quranRandom.link}`,
            });
            selectedCaption = message;
          } catch (uploadErr) {
            console.warn(`⚠️ فشل رفع التلاوة (محاولة ${uploadTry}/3):`, uploadErr.message);
          }
        }

        if (!uploadedFileId) {
          console.error("❌ تعذّر رفع تلاوة القرآن بعد 3 محاولات، تم تخطي البث.");
        } else {
          await safeBroadcast("time_quran", async () => {
            await broadcastOptimized(
              client,
              quranUsers,
              (user, rl) => sendAudioWithRetry(client, user.id, uploadedFileId, selectedCaption, undefined, rl),
              "time_quran"
            );
          });
        }
      }

      // 💬 الاقتباس اليومي (8:00 PM)
      if (time_quote.includes(time)) {
        console.log("💬 Preparing daily quote from API...");
        const quoteUsers = GetAllUsers.filter((u) => shouldDeliverNotification(u, "quote", { now: nowDate }));
        const photos = await fs.readJson(path.join(__dirname, "./files/json/photo.json"));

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
              (user, rl) => sendMediaWithRetry(client, user.id, quoteMessage, "sendMessage", undefined, 1, quoteMarkup, rl),
              "time_quote"
            );
          });
        } catch (err) {
          console.error("❌ Quote API failed, falling back to photo:", err.message);
          const randomPhoto = photos[Math.floor(Math.random() * photos.length)];
          const photoUrl = randomPhoto?.path || randomPhoto;

          try {
            const fallbackFileId = await uploadMediaForBroadcast(client, "sendPhoto", { url: photoUrl }, {
              cacheKey: `photo:${photoUrl}`,
            });
            await safeBroadcast("time_quote_fallback", async () => {
              await broadcastOptimized(
                client,
                quoteUsers,
                (user, rl) => sendPhotoWithRetry(client, user.id, fallbackFileId, undefined, undefined, rl),
                "time_quote_fallback"
              );
            });
          } catch (fbErr) {
            console.error("❌ Quote fallback photo failed:", fbErr.message);
          }
        }
      }
    } catch (err) {
      console.error("❌ Scheduled tick error:", err?.message || err);
    }
  }, 20000);
}
