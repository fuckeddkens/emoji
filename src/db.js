import { createClient } from "@supabase/supabase-js";

export const db = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } }
);

export async function ensureUser(from) {
  const row = {
    telegram_id: from.id,
    username: from.username || null,
    first_name: from.first_name || null,
    updated_at: new Date().toISOString()
  };
  const { error } = await db.from("users").upsert(row, { onConflict: "telegram_id" });
  if (error) throw error;
}

export async function getBalance(userId) {
  const { data, error } = await db.from("users")
    .select("generations").eq("telegram_id", userId).single();
  if (error) throw error;
  return data.generations;
}

export async function setState(userId, state) {
  const { error } = await db.from("user_states").upsert({
    telegram_id: userId, state, updated_at: new Date().toISOString()
  }, { onConflict: "telegram_id" });
  if (error) throw error;
}

export async function getState(userId) {
  const { data, error } = await db.from("user_states")
    .select("state").eq("telegram_id", userId).maybeSingle();
  if (error) throw error;
  return data?.state || null;
}

export async function clearState(userId) {
  const { error } = await db.from("user_states").delete().eq("telegram_id", userId);
  if (error) throw error;
}

export async function listTemplates() {
  const { data, error } = await db.from("templates")
    .select("id,title,active").eq("active", true).order("created_at");
  if (error) throw error;
  return data || [];
}

export async function getTemplate(id) {
  const { data, error } = await db.from("templates")
    .select("id,title,lottie_json,active").eq("id", id).eq("active", true).single();
  if (error) throw error;
  return data;
}

export async function creditPayment({ telegramId, generations, stars, chargeId, payload }) {
  const { data, error } = await db.rpc("credit_star_payment", {
    p_telegram_id: telegramId,
    p_generations: generations,
    p_stars: stars,
    p_charge_id: chargeId,
    p_payload: payload
  });
  if (error) throw error;
  return data;
}

export async function changeBalance({ telegramId, amount, operation, adminId }) {
  const { data, error } = await db.rpc("admin_change_generations", {
    p_telegram_id: telegramId,
    p_amount: amount,
    p_operation: operation,
    p_admin_id: adminId
  });
  if (error) throw error;
  return data;
}

export async function spendGeneration(telegramId, reason = "emoji_generation") {
  const { data, error } = await db.rpc("spend_generation", {
    p_telegram_id: telegramId,
    p_reason: reason
  });
  if (error) throw error;
  return data;
}

export async function getStickerPack(userId) {
  const { data, error } = await db.from("users")
    .select("sticker_set_name,sticker_set_title,sticker_count")
    .eq("telegram_id", userId).single();
  if (error) throw error;
  return data;
}

export async function saveStickerPack(userId, { name, title, count }) {
  const { error } = await db.from("users").update({
    sticker_set_name: name, sticker_set_title: title, sticker_count: count,
    updated_at: new Date().toISOString()
  }).eq("telegram_id", userId);
  if (error) throw error;
}

export async function clearStickerPack(userId) {
  const { error } = await db.from("users").update({
    sticker_set_name: null, sticker_set_title: null, sticker_count: 0,
    updated_at: new Date().toISOString()
  }).eq("telegram_id", userId);
  if (error) throw error;
}
console.log("SUPABASE CHECK:", {
  urlExists: Boolean(process.env.SUPABASE_URL),
  keyExists: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
  url: process.env.SUPABASE_URL?.split("/").slice(0, 3).join("/")
});
