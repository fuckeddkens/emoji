import { Telegraf, Markup } from "telegraf";
import { gunzipSync } from 'node:zlib';
import crypto from "node:crypto";
import { PACKS, isAdmin } from "./config.js";
import {
  db, ensureUser, getBalance, setState, getState, clearState,
  listTemplates, getTemplate, creditPayment, changeBalance, spendGeneration,
  getStickerPack, saveStickerPack, clearStickerPack
} from "./db.js";
import { replaceKnownSTWithNickname, toTelegramTgs } from "./generator.js";
import { createCustomEmojiSet, addCustomEmojiToSet } from "./telegram-sticker-set.js";

const bot = new Telegraf(process.env.BOT_TOKEN);
const pendingTgs = new Map();
const mainMenu = () => {
  const rows = [];
  const appUrl = process.env.MINI_APP_URL || process.env.PUBLIC_BASE_URL;
  if (appUrl && /^https:\/\//i.test(appUrl)) rows.push([Markup.button.webApp("🚀 Открыть Emoji Studio", appUrl)]);
  rows.push(["🎨 Создать эмодзи", "📦 Мой пак"]);
  rows.push(["💎 Пополнить баланс", "👤 Мой баланс"]);
  rows.push(["❓ Помощь"]);
  return Markup.keyboard(rows).resize();
};

const safe = async (ctx, fn) => {
  try { await fn(); }
  catch (e) {
    console.error("Bot handler error:", e);
    try { await ctx.reply("Произошла ошибка. Попробуй ещё раз позже."); } catch {}
  }
};

bot.start(ctx => safe(ctx, async () => {
  await ensureUser(ctx.from);
  await ctx.reply(
    `Привет, ${ctx.from.first_name || "друг"}! Здесь можно создавать именные анимированные эмодзи.`,
    mainMenu()
  );
}));

bot.hears("👤 Мой баланс", ctx => safe(ctx, async () => {
  await ensureUser(ctx.from);
  const balance = await getBalance(ctx.from.id);
  await ctx.reply(`На твоём балансе: ${balance} генераций.`, mainMenu());
}));

bot.hears("❓ Помощь", ctx => ctx.reply(
  "Выбери «Создать эмодзи», чтобы начать. Одна успешная генерация стоит 1 генерацию с баланса. Новые эмодзи добавляются в твой пак (до 200 штук). Команда /newpack начинает новый набор. Пополнение — за Telegram Stars."
));

bot.hears("💎 Пополнить баланс", ctx => safe(ctx, async () => {
  const buttons = Object.entries(PACKS).map(([key, p]) => [
    Markup.button.callback(
      `${p.generations} генераций — ${p.stars} ⭐${key === "p100" ? " · ВЫГОДНО!" : ""}`,
      `buy:${key}`
    )
  ]);
  await ctx.reply("Выбери пакет пополнения:", Markup.inlineKeyboard(buttons));
}));

bot.action(/^buy:(p5|p10|p25|p50|p100)$/, ctx => safe(ctx, async () => {
  const key = ctx.match[1];
  const pack = PACKS[key];
  const payload = `${ctx.from.id}:${key}:${crypto.randomUUID()}`;
  await ctx.answerCbQuery();
  await ctx.telegram.sendInvoice(ctx.from.id, {
  title: pack.title,
  description: `Пополнение баланса на ${pack.generations} генераций`,
  payload,
  provider_token: "",
  currency: "XTR",
  prices: [
    { label: pack.title, amount: pack.stars }
  ]
}));

bot.on("pre_checkout_query", ctx => safe(ctx, async () => {
  const q = ctx.preCheckoutQuery;
  const [userId, key] = String(q.invoice_payload || "").split(":");
  const pack = PACKS[key];
  const valid = pack && Number(userId) === q.from.id &&
    q.currency === "XTR" && q.total_amount === pack.stars;
  await ctx.answerPreCheckoutQuery(Boolean(valid), valid ? undefined : "Не удалось проверить заказ. Создай новый счёт.");
}));

bot.on("message:successful_payment", ctx => safe(ctx, async () => {
  const payment = ctx.message.successful_payment;
  if (!payment) return;
  const [userId, key] = String(payment.invoice_payload || "").split(":");
  const pack = PACKS[key];
  if (!pack || Number(userId) !== ctx.from.id || payment.currency !== "XTR" ||
      payment.total_amount !== pack.stars) {
    await ctx.reply("Платёж получен, но заказ требует проверки администратором.");
    console.error("Payment validation mismatch", payment);
    return;
  }
  const result = await creditPayment({
    telegramId: ctx.from.id,
    generations: pack.generations,
    stars: pack.stars,
    chargeId: payment.telegram_payment_charge_id,
    payload: payment.invoice_payload
  });
  const balance = await getBalance(ctx.from.id);
  await ctx.reply(
    result?.already_processed
      ? `Этот платёж уже был обработан. Баланс: ${balance} генераций.`
      : `Оплата прошла! Начислено ${pack.generations} генераций. Баланс: ${balance}.`,
    mainMenu()
  );
}));

bot.hears("🎨 Создать эмодзи", ctx => safe(ctx, async () => {
  await ensureUser(ctx.from);
  const balance = await getBalance(ctx.from.id);
  if (balance < 1) {
    await ctx.reply("На балансе нет генераций. Пополни его в разделе «Пополнить баланс».");
    return;
  }
  const templates = await listTemplates();
  if (!templates.length) {
    await ctx.reply("Пока нет доступных шаблонов. Загляни позже!");
    return;
  }
  await ctx.reply("Выбери шаблон:", Markup.inlineKeyboard(
    templates.map(t => [Markup.button.callback(t.title, `template:${t.id}`)])
  ));
}));

bot.action(/^template:(\d+)$/, ctx => safe(ctx, async () => {
  const templateId = Number(ctx.match[1]);
  await getTemplate(templateId);
  await setState(ctx.from.id, { step: "nickname", templateId });
  await ctx.answerCbQuery();
  await ctx.reply("Отправь ник или короткую надпись для эмодзи (до 20 символов). Поддерживаются латиница и кириллица.");
}));

bot.on("text", (ctx, next) => safe(ctx, async () => {
  const state = await getState(ctx.from.id);
  if (!state || state.step !== "nickname") return next();
  const nickname = ctx.message.text.trim();
  if (!nickname || nickname.length > 20 || !/^[\p{L}\p{N} _.-]+$/u.test(nickname)) {
    await ctx.reply("Надпись: 1–20 символов, только буквы, цифры, пробел, точка, дефис или подчёркивание.");
    return;
  }
  await setState(ctx.from.id, { ...state, step: "font", nickname });
  await ctx.reply("Выбери шрифт:", Markup.inlineKeyboard([
    [Markup.button.callback("Lato", "font:lato"), Markup.button.callback("Noto Sans", "font:noto")]
  ]));
}));

bot.action(/^font:(lato|noto)$/, ctx => safe(ctx, async () => {
  const state = await getState(ctx.from.id);
  if (!state || state.step !== "font") return ctx.answerCbQuery("Начни создание эмодзи заново.");
  await setState(ctx.from.id, { ...state, step: "main_color", font: ctx.match[1] });
  await ctx.answerCbQuery();
  await ctx.reply("Выбери основной цвет эмодзи:", Markup.inlineKeyboard([
    [Markup.button.callback("Синий", "maincolor:#36A3FF"), Markup.button.callback("Розовый", "maincolor:#FF5C9A")],
    [Markup.button.callback("Зелёный", "maincolor:#42C77A"), Markup.button.callback("Золотой", "maincolor:#FFC247")],
    [Markup.button.callback("Фиолетовый", "maincolor:#9A6BFF"), Markup.button.callback("Белый", "maincolor:#FFFFFF")]
  ]));
}));

bot.action(/^maincolor:(#[0-9A-Fa-f]{6})$/, ctx => safe(ctx, async () => {
  const state = await getState(ctx.from.id);
  if (!state || state.step !== "main_color") return ctx.answerCbQuery("Начни создание эмодзи заново.");
  await setState(ctx.from.id, { ...state, step: "text_color", mainColor: ctx.match[1] });
  await ctx.answerCbQuery();
  await ctx.reply("Теперь выбери цвет ника:", Markup.inlineKeyboard([
    [Markup.button.callback("Белый", "textcolor:#FFFFFF"), Markup.button.callback("Чёрный", "textcolor:#202020")],
    [Markup.button.callback("Жёлтый", "textcolor:#FFE45C"), Markup.button.callback("Голубой", "textcolor:#7BE7FF")],
    [Markup.button.callback("Розовый", "textcolor:#FF75B8"), Markup.button.callback("Зелёный", "textcolor:#75E6A4")]
  ]));
}));

bot.action(/^textcolor:(#[0-9A-Fa-f]{6})$/, ctx => safe(ctx, async () => {
  const state = await getState(ctx.from.id);
  if (!state || state.step !== "text_color") return ctx.answerCbQuery("Начни создание эмодзи заново.");
  await ctx.answerCbQuery("Создаю эмодзи...");
  const template = await getTemplate(state.templateId);
  const lottie = replaceKnownSTWithNickname(template.lottie_json, state.nickname, {
    nicknameColor: ctx.match[1], mainColor: state.mainColor, font: state.font
  });
  const tgs = toTelegramTgs(lottie);
  await spendGeneration(ctx.from.id, `template:${state.templateId}`);
  let telegramPublished = false;
  try {
    const me = await ctx.telegram.getMe();
    let pack = await getStickerPack(ctx.from.id);
    let name = pack.sticker_set_name;
    let title = pack.sticker_set_title;
    let count = Number(pack.sticker_count || 0);
    if (!name || count >= 200) {
      name = `e${ctx.from.id}_${crypto.randomBytes(3).toString("hex")}_by_${me.username}`;
      title = (`Эмодзи ${state.nickname}`).slice(0, 64);
      await createCustomEmojiSet({ userId: ctx.from.id, name, title, tgs, emoji: "✨" });
      count = 1;
    } else {
      try {
        await addCustomEmojiToSet({ userId: ctx.from.id, name, tgs, emoji: "✨" });
        count += 1;
      } catch (error) {
        const msg = String(error.message).toLowerCase();
        if (!msg.includes("stickerset_invalid") && !msg.includes("sticker set not found")) throw error;
        name = `e${ctx.from.id}_${crypto.randomBytes(3).toString("hex")}_by_${me.username}`;
        title = (`Эмодзи ${state.nickname}`).slice(0, 64);
        await createCustomEmojiSet({ userId: ctx.from.id, name, title, tgs, emoji: "✨" });
        count = 1;
      }
    }
    telegramPublished = true;
    await saveStickerPack(ctx.from.id, { name, title, count });
    await clearState(ctx.from.id);
    const balance = await getBalance(ctx.from.id);
    await ctx.reply(
      `Готово! Эмодзи добавлен в твой Telegram-пак.\n\nВ паке: ${count} эмодзи\nОстаток: ${balance} генераций`,
      Markup.inlineKeyboard([[Markup.button.url("📦 Открыть мой пак", `https://t.me/addemoji/${name}`)]]).reply_markup
    );
  } catch (error) {
    if (!telegramPublished) {
      const { error: refundError } = await db.rpc("refund_generation", {
        p_telegram_id: ctx.from.id, p_reason: `failed_template:${state.templateId}`
      });
      if (refundError) console.error("Could not refund failed generation:", refundError);
    }
    throw error;
  }
}));

bot.hears("📦 Мой пак", ctx => safe(ctx, async () => {
  await ensureUser(ctx.from);
  const pack = await getStickerPack(ctx.from.id);
  if (!pack.sticker_set_name) return ctx.reply("Пак пока пуст. Создай первое эмодзи — бот автоматически создаст набор.");
  await ctx.reply(
    `Твой набор: ${pack.sticker_set_title || "Мои эмодзи"}\nЭмодзи в наборе: ${pack.sticker_count || 0}`,
    Markup.inlineKeyboard([[Markup.button.url("📦 Открыть мой пак", `https://t.me/addemoji/${pack.sticker_set_name}`)]])
  );
}));

bot.command("newpack", ctx => safe(ctx, async () => {
  await ensureUser(ctx.from);
  await clearStickerPack(ctx.from.id);
  await ctx.reply("Готово. Следующая генерация начнёт новый пак.");
}));

bot.command("admin", ctx => safe(ctx, async () => {
  if (!isAdmin(ctx.from.id)) return ctx.reply("Нет доступа.");
  await ctx.reply(
    "Админ-панель:\n/addbalance ID КОЛИЧЕСТВО — начислить генерации\n/removebalance ID КОЛИЧЕСТВО — списать генерации\n/setbalance ID КОЛИЧЕСТВО — установить баланс\n\nЧтобы добавить шаблон, отправь JSON-файл с подписью: /addemoji Название"
  );
}));

bot.command("addbalance", ctx => adminBalance(ctx, "add"));
bot.command("removebalance", ctx => adminBalance(ctx, "remove"));
bot.command("setbalance", ctx => adminBalance(ctx, "set"));

async function adminBalance(ctx, operation) {
  if (!isAdmin(ctx.from.id)) return ctx.reply("Нет доступа.");
  const [, id, amountRaw] = ctx.message.text.trim().split(/\s+/);
  const amount = Number(amountRaw);
  if (!/^\d+$/.test(id || "") || !Number.isInteger(amount) || amount < 0 ||
      (operation !== "set" && amount === 0)) {
    return ctx.reply("Формат: /addbalance ID КОЛИЧЕСТВО");
  }
  const result = await changeBalance({
    telegramId: Number(id), amount, operation, adminId: ctx.from.id
  });
  await ctx.reply(`Операция выполнена. Текущий баланс: ${result.balance} генераций.`);
}



bot.on("document", ctx => safe(ctx, async () => {
  if (!isAdmin(ctx.from.id)) {
    return ctx.reply("Нет доступа.");
  }

  const doc = ctx.message.document;
  const fileName = (doc.file_name || "").toLowerCase();

  if (!fileName.endsWith(".tgs") || doc.file_size > 64 * 1024) {
    return ctx.reply("Нужен TGS-файл размером не более 64 КБ.");
  }

  const link = await ctx.telegram.getFileLink(doc.file_id);
  const response = await fetch(link.href);

  if (!response.ok) {
    throw new Error("Не удалось скачать TGS-файл.");
  }

  const compressed = Buffer.from(await response.arrayBuffer());

  if (
    compressed.length < 2 ||
    compressed.subarray(0, 2).toString("hex") !== "1f8b"
  ) {
    return ctx.reply("Файл не является корректным TGS.");
  }

  let lottie;

  try {
    const decompressed = gunzipSync(compressed, {
      maxOutputLength: 2_000_000
    });

    lottie = JSON.parse(decompressed.toString("utf8"));
  } catch {
    return ctx.reply("Не удалось распаковать TGS-файл.");
  }

  if (
    !lottie ||
    lottie.w !== 512 ||
    lottie.h !== 512 ||
    !(lottie.fr >= 30 && lottie.fr <= 60) ||
    !Number.isFinite(lottie.ip) ||
    !Number.isFinite(lottie.op) ||
    lottie.op <= lottie.ip ||
    lottie.op - lottie.ip > lottie.fr * 3 ||
    !Array.isArray(lottie.layers)
  ) {
    return ctx.reply("TGS не подходит по параметрам Telegram.");
  }

  pendingTgs.set(ctx.from.id, lottie);

  await ctx.reply(
    "Файл получен! Теперь отправь название шаблона отдельным сообщением."
  );
}));

bot.on("text", ctx => safe(ctx, async () => {
  if (!isAdmin(ctx.from.id)) return;

  const title = ctx.message.text.trim();

  if (title.startsWith("/")) return;

  const lottie = pendingTgs.get(ctx.from.id);

  if (!lottie) return;

  if (!title || title.length > 60) {
    return ctx.reply("Название должно содержать от 1 до 60 символов.");
  }

  const { error } = await db.from("templates").insert({
    title,
    lottie_json: lottie,
    active: true,
    created_by: ctx.from.id
  });

  if (error) throw error;

  pendingTgs.delete(ctx.from.id);

  await ctx.reply(
    `Шаблон «${title}» успешно добавлен!`,
    mainMenu()
  );
}));

export default bot;
