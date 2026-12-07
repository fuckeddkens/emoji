import bot from "../../src/bot.js";

export default async (request) => {
  if (request.method !== "POST") {
    return new Response("Telegram webhook is ready", { status: 200 });
  }
  const secret = request.headers.get("x-telegram-bot-api-secret-token");
  if (!process.env.WEBHOOK_SECRET || secret !== process.env.WEBHOOK_SECRET) {
    return new Response("Forbidden", { status: 403 });
  }
  try {
    const update = await request.json();
    await bot.handleUpdate(update);
    return new Response("OK", { status: 200 });
  } catch (error) {
    console.error("Webhook error:", error);
    return new Response("Internal error", { status: 500 });
  }
};
