const token = process.env.BOT_TOKEN;
const secret = process.env.WEBHOOK_SECRET;
const base = process.env.PUBLIC_BASE_URL;
if (!token || !secret || !base) {
  throw new Error("Set BOT_TOKEN, WEBHOOK_SECRET and PUBLIC_BASE_URL first.");
}
const url = `${base.replace(/\/$/, "")}/telegram`;
const appUrl = (process.env.MINI_APP_URL || base).replace(/\/$/, "");
const response = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    url,
    secret_token: secret,
    allowed_updates: ["message", "callback_query", "pre_checkout_query"]
  })
});
const data = await response.json();
console.log(data);
if (!data.ok) process.exit(1);

const menuResponse = await fetch(`https://api.telegram.org/bot${token}/setChatMenuButton`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ menu_button: { type: "web_app", text: "Emoji Studio", web_app: { url: appUrl } } })
});
const menuData = await menuResponse.json();
console.log("Mini App menu button:", menuData);
if (!menuData.ok) process.exit(1);
