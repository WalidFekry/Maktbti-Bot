// commandAdmin.js
import error_handling from "./module/error_handling.js";
import get_database_telegram from "./module/get_database_telegram.js";
import { sleep, isDeadChatError } from "./module/broadcastUtils.js";
import { sharedBroadcastQueue } from "./module/broadcastEngine.js";
import { isBotOwner as checkBotOwner, DEFAULT_ADMIN_ID } from "./module/auth.js";
import { removeDeadChat } from "./module/database_telegram.js";
import { getGlobalHijriOffset, setGlobalHijriOffset } from "./module/schedulerState.js";

const WAVE_SIZE = 25;
const WAVE_INTERVAL_MS = 1050;

// ✅ Retry مع إيقاف جماعي عند 429 وإرجاع حالة دقيقة ("sent" | "skipped" | "failed")
async function sendWithRetry(client, method, chatId, payload, attempt = 1, rateLimitState = null) {
  try {
    await client.telegram[method](chatId, ...payload);
    return "sent";
  } catch (error) {
    const desc = error.response?.description || "";
    const code = error.response?.error_code;

    if ((code === 429 || desc.includes("Too Many Requests")) && attempt < 5) {
      const retryAfterSec = error.response?.parameters?.retry_after || 5;
      const waitMs = (retryAfterSec + 1) * 1000;
      if (rateLimitState) {
        rateLimitState.pauseUntil = Math.max(rateLimitState.pauseUntil, Date.now() + waitMs);
      }
      console.warn(`⚠️ Rate limit.. wait ${retryAfterSec + 1}s`);
      await sleep(waitMs);
      return sendWithRetry(client, method, chatId, payload, attempt + 1, rateLimitState);
    }

    if ((code === 504 || code === 502 || desc.includes("Timeout") || error.code === "ETIMEDOUT" || error.code === "ECONNRESET") && attempt < 4) {
      await sleep(3000);
      return sendWithRetry(client, method, chatId, payload, attempt + 1, rateLimitState);
    }

    if (isDeadChatError(desc)) {
      removeDeadChat(chatId);
      return "skipped";
    }

    await error_handling(error, client);
    return "failed";
  }
}

// ✅ Broadcast (بمعدل ثابت وآمن مع إحصائيات دقيقة)
async function broadcastOptimized(client, users, sendFn, label = "manual") {
  const ADMIN_ID = DEFAULT_ADMIN_ID;

  let sent = 0;
  let skipped = 0;
  let failed = 0;
  const rateLimitState = { pauseUntil: 0 };

  const startTime = new Date();
  const totalWaves = Math.ceil(users.length / WAVE_SIZE);

  console.log("══════════════════════════════");
  console.log(`🚀 Broadcast: ${label}`);
  console.log(`👥 Users: ${users.length} | Waves: ${totalWaves}`);
  console.log("══════════════════════════════");

  for (let i = 0; i < users.length; i += WAVE_SIZE) {
    const now = Date.now();
    if (rateLimitState.pauseUntil > now) {
      await sleep(rateLimitState.pauseUntil - now);
    }

    const waveStart = Date.now();
    const wave = users.slice(i, i + WAVE_SIZE);
    const waveNum = Math.floor(i / WAVE_SIZE) + 1;

    await Promise.allSettled(
      wave.map(async (u) => {
        const status = await sendFn(u, rateLimitState);
        if (status === "sent") sent++;
        else if (status === "skipped") skipped++;
        else failed++;
      })
    );

    if (waveNum % 20 === 0 || waveNum === totalWaves) {
      console.log(
        `📦 Wave ${waveNum}/${totalWaves} | ✅ ${sent} | 🚫 ${skipped} | ❌ ${failed}`
      );
    }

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

  const summary =
    `📢 <b>تم الانتهاء من الإرسال (${label})</b>\n\n` +
    `👥 المستخدمين: ${users.length}\n` +
    `✅ تم: ${sent}\n` +
    `🚫 محذوف/محظور: ${skipped}\n` +
    `❌ فشل: ${failed}\n` +
    `⚡ السرعة: ${avgRate} رسالة/ث\n` +
    `⏱️ المدة: ${durationText}\n` +
    `🕒 البداية: ${startTime.toLocaleString("ar-EG")}\n` +
    `🕔 النهاية: ${endTime.toLocaleString("ar-EG")}`;

  console.log("══════════════════════════════");
  console.log(`🏁 Done ${label}`);
  console.log(`✅ ${sent} | 🚫 ${skipped} | ❌ ${failed} (${avgRate} msg/s)`);
  console.log("══════════════════════════════");

  try {
    await client.telegram.sendMessage(ADMIN_ID, summary, { parse_mode: "HTML" });
  } catch (err) {
    console.log("⚠️ Failed to send summary");
  }
}

// ✅ Queue (موحّد مع الداشبورد والنشر التلقائي)
const safeBroadcast = sharedBroadcastQueue;

// ✅ استخراج الميديا
function extractMedia(ctx, type) {
  const msg = ctx.message;
  const reply = msg.reply_to_message;

  if (type === "photo") {
    const photos = reply?.photo || msg.photo;
    return photos?.[photos.length - 1]?.file_id;
  }

  if (type === "video") return reply?.video?.file_id || msg.video?.file_id;
  if (type === "audio") return reply?.audio?.file_id || msg.audio?.file_id;
  if (type === "document") return reply?.document?.file_id || msg.document?.file_id;

  return null;
}

export default async function commandAdmin(client, config) {
  const VALID_USER_TYPES = ["all", "private", "group", "supergroup", "channel"];

  const isBotOwner = (ctx) => checkBotOwner(ctx, config);

  async function getUsers(type) {
    return await get_database_telegram(type, { maxAgeMs: 60 * 1000 });
  }

  // ✅ TEXT
  client.command("sendtext", async (ctx) => {
    if (!isBotOwner(ctx)) return;

    const args = ctx.message.text.split(" ");
    const userType = args[1];
    const message = args.slice(2).join(" ") || ctx.message.reply_to_message?.text;

    if (!VALID_USER_TYPES.includes(userType) || !message)
      return ctx.reply("❌ /sendtext all message");

    const users = await getUsers(userType);
    await ctx.reply(`🚀 جاري بدء بث (text) إلى ${users.length} محادثة في الخلفية؛ سيصلك ملخص فور الانتهاء.`);

    safeBroadcast("text", async () =>
      broadcastOptimized(client, users, (u, rl) =>
        sendWithRetry(client, "sendMessage", u.id, [message, { parse_mode: "HTML" }], 1, rl)
        , "text")
    ).catch((err) => console.error("❌ Background broadcast error:", err?.message || err));
  });

  // ✅ MEDIA
  function registerMediaCommand(command, type) {
    client.command(command, async (ctx) => {
      if (!isBotOwner(ctx)) return;

      const args = ctx.message.text.split(" ");
      const userType = args[1];

      if (!VALID_USER_TYPES.includes(userType))
        return ctx.reply(`❌ /${command} all`);

      const file_id = extractMedia(ctx, type);

      if (!file_id) return ctx.reply("⚠️ اعمل Reply على الميديا");

      const caption =
        ctx.message.caption ||
        ctx.message.reply_to_message?.caption ||
        "";

      const users = await getUsers(userType);
      await ctx.reply(`🚀 جاري بدء بث (${type}) إلى ${users.length} محادثة في الخلفية؛ سيصلك ملخص فور الانتهاء.`);

      safeBroadcast(type, async () =>
        broadcastOptimized(client, users, (u, rl) =>
          sendWithRetry(
            client,
            `send${type[0].toUpperCase() + type.slice(1)}`,
            u.id,
            [file_id, { caption, parse_mode: "HTML" }],
            1,
            rl
          )
          , type)
      ).catch((err) => console.error("❌ Background broadcast error:", err?.message || err));
    });
  }

  registerMediaCommand("sendphoto", "photo");
  registerMediaCommand("sendvideo", "video");
  registerMediaCommand("sendaudio", "audio");
  registerMediaCommand("senddocument", "document");

  // 🌙 ضبط إزاحة الهلال الهجري العالمية عند ثبوت الرؤية الشرعية
  client.command("sethijrioffset", async (ctx) => {
    if (!isBotOwner(ctx)) return;
    const arg = ctx.message.text.split(" ")[1];
    if (arg === undefined) {
      return ctx.reply(`🌙 الإزاحة الهجرية الحالية: ${getGlobalHijriOffset()} يوم\nللتعديل: /sethijrioffset -1 أو 0 أو 1`);
    }
    const ok = setGlobalHijriOffset(Number(arg));
    if (!ok) return ctx.reply("❌ القيمة المسموحة بين -2 و +2 فقط.");
    await ctx.reply(`✅ تم ضبط إزاحة الهلال الهجري العالمية إلى: ${Number(arg)} يوم`);
  });
}