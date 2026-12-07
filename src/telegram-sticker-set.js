const apiBase = () => `https://api.telegram.org/bot${process.env.BOT_TOKEN}`;

async function callTelegram(method, fields, fileBuffer) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, String(value));
  if (fileBuffer) {
    form.set('sticker_file', new Blob([fileBuffer], { type: 'application/x-tgsticker' }), 'emoji.tgs');
  }
  const response = await fetch(`${apiBase()}/${method}`, { method: 'POST', body: form });
  const payload = await response.json().catch(() => null);
  console.log('TELEGRAM DEBUG:', {
  method,
  fileSize: fileBuffer?.length,
  fileHeader: fileBuffer?.subarray(0, 2).toString('hex'),
  response: payload
});
  if (!response.ok || !payload?.ok) {
    const error = new Error(payload?.description || `Telegram API ${method} failed (${response.status})`);
    error.telegramCode = payload?.error_code || response.status;
    throw error;
  }
  return payload.result;
}

export async function createCustomEmojiSet({ userId, name, title, tgs, emoji = '✨' }) {
  const sticker = { sticker: 'attach://sticker_file', format: 'animated', emoji_list: [emoji] };
  return callTelegram('createNewStickerSet', {
    user_id: userId,
    name,
    title: title.slice(0, 64),
    sticker_type: 'custom_emoji',
    stickers: JSON.stringify([sticker])
  }, tgs);
}

export async function addCustomEmojiToSet({ userId, name, tgs, emoji = '✨' }) {
  const sticker = { sticker: 'attach://sticker_file', format: 'animated', emoji_list: [emoji] };
  return callTelegram('addStickerToSet', {
    user_id: userId,
    name,
    sticker: JSON.stringify(sticker)
  }, tgs);
}
