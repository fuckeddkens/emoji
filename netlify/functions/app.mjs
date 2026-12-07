import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { PACKS, isAdmin } from '../../src/config.js';
import { replaceKnownSTWithNickname, toTelegramTgs } from '../../src/generator.js';
import { createCustomEmojiSet, addCustomEmojiToSet } from '../../src/telegram-sticker-set.js';

const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
});

function verifyInitData(initData) {
  if (!initData || !process.env.BOT_TOKEN) throw new Error('Открой Mini App через Telegram.');
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) throw new Error('Не удалось проверить Telegram-сессию.');
  params.delete('hash');
  const authDate = Number(params.get('auth_date'));
  if (!Number.isFinite(authDate) || Date.now() / 1000 - authDate > 86400 || authDate - Date.now() / 1000 > 60) {
    throw new Error('Сессия устарела. Закрой и снова открой Mini App.');
  }
  const dataCheckString = [...params.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`).join('\n');
  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(process.env.BOT_TOKEN).digest();
  const calculated = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest();
  let supplied;
  try { supplied = Buffer.from(hash, 'hex'); } catch { throw new Error('Некорректная подпись Telegram.'); }
  if (supplied.length !== calculated.length || !crypto.timingSafeEqual(supplied, calculated)) {
    throw new Error('Подпись Telegram недействительна.');
  }
  const user = JSON.parse(params.get('user') || 'null');
  if (!user?.id) throw new Error('Telegram не передал данные пользователя.');
  return user;
}

async function ensureUser(user) {
  const { error } = await db.from('users').upsert({
    telegram_id: user.id, username: user.username || null,
    first_name: user.first_name || null, updated_at: new Date().toISOString()
  }, { onConflict: 'telegram_id' });
  if (error) throw error;
}
async function getBalance(id) {
  const { data, error } = await db.from('users').select('generations,sticker_set_name,sticker_set_title,sticker_count')
    .eq('telegram_id', id).single();
  if (error) throw error;
  return data;
}
async function telegramApi(method, body) {
  const response = await fetch(`https://api.telegram.org/bot${process.env.BOT_TOKEN}/${method}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(result.description || `Telegram API ${method} error`);
  return result.result;
}

export default async (request) => {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const body = await request.json();
    const user = verifyInitData(body.initData);
    await ensureUser(user);
    const action = body.action;

    if (action === 'bootstrap')
if (action === 'preview') {
  const templateId = Number(body.templateId);

  if (!Number.isSafeInteger(templateId)) {
    return json({ error: 'Выбери шаблон.' }, 400);
  }

  const { data: template, error } = await db
    .from('templates')
    .select('id,title,lottie_json')
    .eq('id', templateId)
    .eq('active', true)
    .single();

  if (error || !template) {
    return json({ error: 'Шаблон не найден.' }, 404);
  }

  const nickname = String(body.nickname || 'ТВОЙ НИК').trim();
  const nicknameColor = /^#[0-9a-f]{6}$/i.test(body.nicknameColor || '')
    ? body.nicknameColor : '#FFFFFF';
  const mainColor = /^#[0-9a-f]{6}$/i.test(body.mainColor || '')
    ? body.mainColor : '#36A3FF';

  let animationData = template.lottie_json;
  let personalizationAvailable = true;

  try {
    animationData = replaceKnownSTWithNickname(
      template.lottie_json,
      nickname,
      {
        nicknameColor,
        mainColor,
        font: body.font === 'noto' ? 'noto' : 'lato'
      }
    );
  } catch (error) {
    personalizationAvailable = false;
  }

  return json({ animationData, personalizationAvailable });
}
 {
      const [account, templatesResult] = await Promise.all([
        getBalance(user.id), db.from('templates').select('id,title').eq('active', true).order('created_at')
      ]);
      if (templatesResult.error) throw templatesResult.error;
      return json({ user: { id: user.id, first_name: user.first_name || '' }, ...account,
        templates: templatesResult.data || [], packs: PACKS, admin: isAdmin(user.id) });
    }
let animationData = template.lottie_json;
  let personalizationAvailable = true;

  try {
    animationData = replaceKnownSTWithNickname(template.lottie_json, nickname, {
      nicknameColor,
      mainColor,
      font: body.font === 'noto' ? 'noto' : 'lato'
    });
  } catch (error) {
    // Если шаблон не поддерживает замену надписи,
    // всё равно показываем исходную анимацию.
    personalizationAvailable = false;
  }

  return json({
    animationData,
    personalizationAvailable
  });
}
    if (action === 'invoice') {
      const pack = PACKS[body.packKey];
      if (!pack) return json({ error: 'Неизвестный пакет.' }, 400);
      const payload = `${user.id}:${body.packKey}:${crypto.randomUUID()}`;
      const link = await telegramApi('createInvoiceLink', {
        title: pack.title, description: `Пополнение баланса на ${pack.generations} генераций`,
        payload, provider_token: '', currency: 'XTR',
        prices: [{ label: pack.title, amount: pack.stars }]
      });
      return json({ invoiceLink: link });
    }

    if (action === 'generate') {
      const nickname = String(body.nickname || '').trim();
      if (!nickname || nickname.length > 20 || !/^[\p{L}\p{N} _.-]+$/u.test(nickname)) {
        return json({ error: 'Надпись должна содержать 1–20 букв, цифр, пробелов, точек, дефисов или подчёркиваний.' }, 400);
      }
      const templateId = Number(body.templateId);
      if (!Number.isSafeInteger(templateId)) return json({ error: 'Выбери шаблон.' }, 400);
      const { data: template, error: templateError } = await db.from('templates')
        .select('id,title,lottie_json').eq('id', templateId).eq('active', true).single();
      if (templateError || !template) return json({ error: 'Шаблон больше недоступен.' }, 404);
      const account = await getBalance(user.id);
      const nicknameColor = /^#[0-9a-f]{6}$/i.test(body.nicknameColor || '') ? body.nicknameColor : '#FFFFFF';
      const mainColor = /^#[0-9a-f]{6}$/i.test(body.mainColor || '') ? body.mainColor : '#36A3FF';
      const lottie = replaceKnownSTWithNickname(template.lottie_json, nickname, {
        nicknameColor, mainColor, font: body.font === 'noto' ? 'noto' : 'lato'
      });
      const tgs = toTelegramTgs(lottie);

      // Atomically charge before calling Telegram, so concurrent requests cannot overspend.
      const { data: spent, error: spendError } = await db.rpc('spend_generation', {
        p_telegram_id: user.id, p_reason: `miniapp_template:${templateId}`
      });
      if (spendError) return json({ error: 'Недостаточно генераций. Пополни баланс.' }, 402);

      try {
        const me = await telegramApi('getMe', {});
        if (!me.username) throw new Error('У бота не задан username.');
        let name = account.sticker_set_name;
        let title = account.sticker_set_title;
        let count = Number(account.sticker_count || 0);
        if (!name || count >= 200) {
          name = `e${user.id}_${crypto.randomBytes(3).toString('hex')}_by_${me.username}`;
          title = (`Эмодзи ${nickname}`).slice(0, 64);
          await createCustomEmojiSet({ userId: user.id, name, title, tgs, emoji: '✨' });
          count = 1;
        } else {
          try {
            await addCustomEmojiToSet({ userId: user.id, name, tgs, emoji: '✨' });
            count += 1;
          } catch (error) {
            const msg = String(error.message).toLowerCase();
            if (!msg.includes('stickerset_invalid') && !msg.includes('sticker set not found')) throw error;
            name = `e${user.id}_${crypto.randomBytes(3).toString('hex')}_by_${me.username}`;
            title = (`Эмодзи ${nickname}`).slice(0, 64);
            await createCustomEmojiSet({ userId: user.id, name, title, tgs, emoji: '✨' });
            count = 1;
          }
        }
        const { error: saveError } = await db.from('users').update({
          sticker_set_name: name, sticker_set_title: title, sticker_count: count,
          updated_at: new Date().toISOString()
        }).eq('telegram_id', user.id);
        if (saveError) {
          console.error('Sticker set created but pack metadata could not be saved:', saveError);
          return json({ ok: true, warning: 'Эмодзи создан, но не удалось обновить данные пака. Напиши администратору.',
            packUrl: `https://t.me/addemoji/${name}`, packName: title, stickerCount: count,
            balance: spent?.balance ?? Math.max(0, account.generations - 1) });
        }
        return json({ ok: true, packUrl: `https://t.me/addemoji/${name}`, packName: title,
          stickerCount: count, balance: spent?.balance ?? Math.max(0, account.generations - 1) });
      } catch (generationError) {
        // If Telegram rejected the sticker, return the reserved generation to the user.
        const { error: refundError } = await db.rpc('refund_generation', {
          p_telegram_id: user.id, p_reason: `failed_miniapp_template:${templateId}`
        });
        if (refundError) console.error('Failed to refund generation:', refundError);
        throw generationError;
      }
    }

    if (action === 'admin') {
      if (!isAdmin(user.id)) return json({ error: 'Нет доступа.' }, 403);
      const [users, templates, payments, ledger] = await Promise.all([
        db.from('users').select('telegram_id,username,first_name,generations,created_at').order('created_at', { ascending: false }).limit(100),
        db.from('templates').select('id,title,active,created_at').order('created_at', { ascending: false }),
        db.from('payments').select('id,telegram_id,generations,stars,created_at').order('created_at', { ascending: false }).limit(20),
        db.from('generation_ledger').select('id,telegram_id,delta,operation,created_at').order('created_at', { ascending: false }).limit(30)
      ]);
      for (const result of [users, templates, payments, ledger]) if (result.error) throw result.error;
      return json({ users: users.data, templates: templates.data, payments: payments.data, ledger: ledger.data });
    }
    if (action === 'adminChangeBalance') {
      if (!isAdmin(user.id)) return json({ error: 'Нет доступа.' }, 403);
      const targetId = String(body.telegramId || '');
      const amount = Number(body.amount);
      const operation = body.operation;
      if (!/^\d+$/.test(targetId) || !Number.isSafeInteger(amount) || amount < 0 || !['add','remove','set'].includes(operation)) {
        return json({ error: 'Проверь Telegram ID, количество и тип операции.' }, 400);
      }
      const { data, error } = await db.rpc('admin_change_generations', {
        p_telegram_id: targetId, p_amount: amount, p_operation: operation, p_admin_id: user.id
      });
      if (error) throw error;
      return json({ ok: true, balance: data.balance });
    }

    if (action === 'adminToggleTemplate') {
      if (!isAdmin(user.id)) return json({ error: 'Нет доступа.' }, 403);
      const id = Number(body.templateId);
      const { data: current, error: readError } = await db.from('templates').select('active').eq('id', id).single();
      if (readError) throw readError;
      const { error } = await db.from('templates').update({ active: !current.active }).eq('id', id);
      if (error) throw error;
      return json({ ok: true, active: !current.active });
    }
    if (action === 'adminAddTemplate') {
      if (!isAdmin(user.id)) return json({ error: 'Нет доступа.' }, 403);
      const title = String(body.title || '').trim().slice(0, 60);
      let lottie;
      try { lottie = typeof body.lottie === 'string' ? JSON.parse(body.lottie) : body.lottie; }
      catch { return json({ error: 'Не удалось прочитать JSON.' }, 400); }
      if (!title || !lottie || !Array.isArray(lottie.layers) || !lottie.v || !lottie.fr || JSON.stringify(lottie).length > 2_000_000) {
        return json({ error: 'Нужны название и корректный Lottie JSON.' }, 400);
      }
      const { error } = await db.from('templates').insert({ title, lottie_json: lottie, active: true, created_by: user.id });
      if (error) throw error;
      return json({ ok: true });
    }
    return json({ error: 'Неизвестное действие.' }, 400);
  } catch (error) {
    console.error('Mini App API:', error);
    return json({ error: error.message || 'Внутренняя ошибка сервера.' }, 400);
  }
};
