(() => {
  'use strict';
  const tg = window.Telegram?.WebApp;
  tg?.ready();
  tg?.expand();
  tg?.setHeaderColor?.('#10121a');
  tg?.setBackgroundColor?.('#10121a');

  const $ = id => document.getElementById(id);
  const state = {
    initData: tg?.initData || '', selectedTemplate: null,
    nicknameColor: '#FFFFFF', mainColor: '#36A3FF', adminData: null
  };
  let toastTimer;
let previewAnimation = null;
let previewTimer = null;
let previewRequest = 0;
let templatePreviewAnimations = [];
let templatePreviewRequest = 0;
  const toast = message => {
    const el = $('toast'); el.textContent = message; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 3000);
  };
  const api = async (action, extra = {}) => {
    if (!state.initData) throw new Error('Открой Mini App кнопкой внутри Telegram.');
    const response = await fetch('/.netlify/functions/app', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action, initData: state.initData, ...extra })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.error) throw new Error(result.error || `Ошибка сервера (${response.status}).`);
    return result;
  };
  const setStatus = (id, message, type = '') => {
    const el = $(id); if (!el) return;
    el.textContent = message; el.className = `status ${type}`;
  };
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  })[c]);

  function selectColor(container, key, button) {
    $(container).querySelectorAll('.swatch').forEach(x => x.classList.remove('selected'));
    button.classList.add('selected'); state[key] = button.dataset.color; updatePreview();
  }
  $('nickname-colors').addEventListener('click', e => {
    const b = e.target.closest('.swatch'); if (b) selectColor('nickname-colors', 'nicknameColor', b);
  });
  $('main-colors').addEventListener('click', e => {
    const b = e.target.closest('.swatch'); if (b) selectColor('main-colors', 'mainColor', b);
  });
function updatePreview() {
  const nick = $('nickname').value.trim() || 'ТВОЙ НИК';
  const host = $('preview-animation');
  const note = document.querySelector('.preview-caption small');

  $('preview-name').textContent = nick;

  document.querySelector('.preview-orbit')
    .style.setProperty('--preview-main', state.mainColor);

  clearTimeout(previewTimer);
  const requestId = ++previewRequest;

  if (previewAnimation) {
    previewAnimation.destroy();
    previewAnimation = null;
  }

  host.innerHTML = '';

  if (!state.selectedTemplate) {
    note.textContent = 'Сначала выбери шаблон';
    return;
  }

  note.textContent = 'Загружаю анимацию…';

  previewTimer = setTimeout(async () => {
    try {
      const result = await api('preview', {
        templateId: state.selectedTemplate,
        nickname: nick,
        font: $('font').value,
        nicknameColor: state.nicknameColor,
        mainColor: state.mainColor
      });

      if (requestId !== previewRequest) return;

      if (!window.lottie) {
        throw new Error('Не удалось загрузить проигрыватель анимации.');
      }

      previewAnimation = window.lottie.loadAnimation({
        container: host,
        renderer: 'svg',
        loop: true,
        autoplay: true,
        animationData: result.animationData,
        rendererSettings: {
          preserveAspectRatio: 'xMidYMid meet'
        }
      });

      note.textContent = result.personalizationAvailable
        ? 'Анимированный предпросмотр · изменения применены'
        : 'Показана исходная анимация шаблона';

    } catch (error) {
      if (requestId !== previewRequest) return;
      host.innerHTML = '';
      note.textContent = 'Не удалось загрузить анимацию: ' + error.message;
    }
  }, 300);
}

  host.innerHTML = '';
  glyph.classList.remove('hidden');

  if (!state.selectedTemplate) {
    note.textContent = 'Сначала выбери шаблон';
    return;
  }

  note.textContent = 'Загружаю анимацию…';

  previewTimer = setTimeout(async () => {
    try {
      const result = await api('preview', {
        templateId: state.selectedTemplate,
        nickname: nick,
        font: $('font').value,
        nicknameColor: state.nicknameColor,
        mainColor: state.mainColor
      });

      if (requestId !== previewRequest) return;

      if (!window.lottie) {
        throw new Error('Не удалось загрузить проигрыватель анимации.');
      }

      glyph.classList.add('hidden');

      previewAnimation = window.lottie.loadAnimation({
        container: host,
        renderer: 'svg',
        loop: true,
        autoplay: true,
        animationData: result.animationData,
        rendererSettings: {
          preserveAspectRatio: 'xMidYMid meet'
        }
      });

      note.textContent = result.personalizationAvailable
        ? 'Анимированный предпросмотр · изменения применены'
        : 'Показана исходная анимация шаблона';

    } catch (error) {
      if (requestId !== previewRequest) return;

      host.innerHTML = '';
      glyph.classList.remove('hidden');
      note.textContent = 'Не удалось загрузить анимацию: ' + error.message;
    }
  }, 300);
}
  $('nickname').addEventListener('input', updatePreview);
  $('font').addEventListener('change', updatePreview);

  document.querySelectorAll('.tab').forEach(button => button.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x === button));
    document.querySelectorAll('.panel').forEach(x => x.classList.toggle('active', x.id === button.dataset.tab));
    if (button.dataset.tab === 'admin') loadAdmin();
  }));

  
function renderTemplates(templates) {
  templatePreviewAnimations.forEach(animation => animation.destroy());
  templatePreviewAnimations = [];

  $('templates').innerHTML = templates.map(t => `
    <button class="template-card ${Number(t.id) === Number(state.selectedTemplate) ? 'selected' : ''}"
      data-id="${Number(t.id)}">
      <div class="template-preview" data-template-preview="${Number(t.id)}">
        <span>✨</span>
      </div>
      <strong>${escapeHtml(t.title)}</strong>
      <small>Анимированный шаблон</small>
    </button>
  `).join('') || '<p class="muted-note">Пока нет шаблонов.</p>';

  $('templates').querySelectorAll('.template-card').forEach(card => {
    card.addEventListener('click', () => {
      state.selectedTemplate = Number(card.dataset.id);
      renderTemplates(templates);
      updatePreview();
    });
  });

  const requestId = ++templatePreviewRequest;

  templates.forEach(async t => {
    const host = document.querySelector(
      `[data-template-preview="${Number(t.id)}"]`
    );

    if (!host) return;

    try {
      const result = await api('preview', {
        templateId: Number(t.id),
        nickname: 'ТВОЙ НИК',
        font: $('font').value,
        nicknameColor: state.nicknameColor,
        mainColor: state.mainColor
      });

      if (requestId !== templatePreviewRequest || !host.isConnected) return;

      if (!window.lottie) return;

      host.innerHTML = '';

      const animation = window.lottie.loadAnimation({
        container: host,
        renderer: 'svg',
        loop: true,
        autoplay: true,
        animationData: result.animationData,
        rendererSettings: {
          preserveAspectRatio: 'xMidYMid meet'
        }
      });

      templatePreviewAnimations.push(animation);

    } catch (error) {
      if (requestId === templatePreviewRequest && host.isConnected) {
        host.textContent = '✨';
      }
    }
  });
}

  function renderPackages(packs) {
    $('packages').innerHTML = Object.entries(packs).map(([key, p]) => `
      <div class="package ${key === 'p100' ? 'best' : ''}"><div class="package-info">
        <b>${p.generations} генераций ${key === 'p100' ? '<span class="best-tag">ВЫГОДНО!</span>' : ''}</b>
        <small>${p.stars} Telegram Stars</small></div>
        <button class="buy-btn" data-pack="${escapeHtml(key)}">Купить · ${p.stars} ⭐</button></div>`).join('');
    $('packages').querySelectorAll('.buy-btn').forEach(btn => btn.addEventListener('click', () => buy(btn.dataset.pack, btn)));
  }
  function renderPack(data) {
    $('balance').textContent = data.generations;
    $('balance-large').textContent = data.generations;
    if (data.sticker_set_name) {
      $('pack-title').textContent = data.sticker_set_title || 'Мой Emoji Pack';
      $('pack-count').textContent = `В наборе ${data.sticker_count || 0} эмодзи`;
      $('open-pack').href = `https://t.me/addemoji/${encodeURIComponent(data.sticker_set_name)}`;
      $('open-pack').classList.remove('hidden');
    } else {
      $('pack-title').textContent = 'Пока пусто';
      $('pack-count').textContent = 'Создай первое эмодзи, чтобы начать коллекцию.';
      $('open-pack').classList.add('hidden');
    }
  }
  async function load() {
    try {
      if (!state.initData) {
        document.querySelector('main').innerHTML = '<section class="panel active"><h2>Открой приложение в Telegram</h2><p class="muted-note">Запусти Mini App через кнопку в боте, чтобы подтвердить аккаунт.</p></section>';
        return;
      }
      const data = await api('bootstrap');
      renderTemplates(data.templates || []); renderPackages(data.packs || {}); renderPack(data);
      if (data.templates?.length) {
  state.selectedTemplate = Number(data.templates[0].id);
  renderTemplates(data.templates);
  updatePreview();
}
      if (data.admin) document.querySelectorAll('.admin-only').forEach(x => x.classList.remove('hidden'));
    } catch (e) { toast(e.message); setStatus('create-status', e.message, 'error'); }
  }
  async function buy(key, button) {
    try {
      button.disabled = true;
      const result = await api('invoice', { packKey: key });
      if (tg?.openInvoice) {
        tg.openInvoice(result.invoiceLink, status => {
          if (status === 'paid') { toast('Оплата принята! Обновляем баланс…'); setTimeout(load, 1200); }
          else if (status === 'failed') toast('Платёж не прошёл.');
        });
      } else if (tg?.openTelegramLink) tg.openTelegramLink(result.invoiceLink);
      else window.location.href = result.invoiceLink;
    } catch (e) { toast(e.message); }
    finally { button.disabled = false; }
  }

  $('generate').addEventListener('click', async () => {
    const nickname = $('nickname').value.trim();
    if (!state.selectedTemplate) return setStatus('create-status', 'Сначала выбери шаблон.', 'error');
    if (!nickname) return setStatus('create-status', 'Введи надпись для эмодзи.', 'error');
    const button = $('generate'); button.disabled = true;
    button.innerHTML = 'Создаю эмодзи…';
    setStatus('create-status', 'Готовлю анимацию и добавляю её в твой пак…');
    try {
      const result = await api('generate', {
        templateId: state.selectedTemplate, nickname, font: $('font').value,
        nicknameColor: state.nicknameColor, mainColor: state.mainColor
      });
      setStatus('create-status', `Готово! В паке ${result.stickerCount} эмодзи. Остаток: ${result.balance}.`, 'success');
      toast('Эмодзи добавлен в твой пак!');
      $('open-pack').href = result.packUrl; $('open-pack').classList.remove('hidden');
      $('pack-title').textContent = result.packName;
      $('pack-count').textContent = `В наборе ${result.stickerCount} эмодзи`;
      $('balance').textContent = result.balance; $('balance-large').textContent = result.balance;
      if (tg?.HapticFeedback) tg.HapticFeedback.notificationOccurred('success');
    } catch (e) {
      setStatus('create-status', e.message, 'error');
      if (tg?.HapticFeedback) tg.HapticFeedback.notificationOccurred('error');
    } finally { button.disabled = false; button.innerHTML = 'Создать эмодзи <span>↗</span>'; }
  });

  function renderAdminUsers(users) {
    const query = ($('user-search').value || '').trim().toLowerCase();
    const filtered = users.filter(u => String(u.telegram_id).includes(query) || String(u.username || '').toLowerCase().includes(query) || String(u.first_name || '').toLowerCase().includes(query));
    $('admin-users').innerHTML = filtered.slice(0, 40).map(u => `
      <div class="admin-row"><div><b>${escapeHtml(u.first_name || 'Пользователь')} ${u.username ? '@' + escapeHtml(u.username) : ''}</b>
      <small>ID ${u.telegram_id} · ${u.generations} генераций</small></div>
      <button class="toggle-btn" data-user="${u.telegram_id}">Выбрать</button></div>`).join('') || '<p class="muted-note">Ничего не найдено.</p>';
    $('admin-users').querySelectorAll('[data-user]').forEach(b => b.addEventListener('click', () => { $('balance-user-id').value = b.dataset.user; }));
  }
  async function loadAdmin() {
    try {
      const d = await api('admin'); state.adminData = d;
      $('admin-stats').innerHTML = `
        <div class="stat"><b>${d.users.length}</b><span>ПОЛЬЗОВАТЕЛИ</span></div>
        <div class="stat"><b>${d.templates.length}</b><span>ШАБЛОНЫ</span></div>
        <div class="stat"><b>${d.payments.reduce((s,p) => s + Number(p.stars), 0)} ⭐</b><span>STARS В ПОСЛЕДНИХ ПЛАТЕЖАХ</span></div>
        <div class="stat"><b>${d.ledger.filter(x => x.operation === 'generation_spent').length}</b><span>ПОСЛЕДНИЕ ГЕНЕРАЦИИ</span></div>`;
      $('admin-templates').innerHTML = d.templates.map(t => `
        <div class="admin-row"><div><b>${escapeHtml(t.title)}</b><small>ID ${t.id} · ${t.active ? 'Активен' : 'Выключен'}</small></div>
        <button class="toggle-btn" data-template="${t.id}">${t.active ? 'Отключить' : 'Включить'}</button></div>`).join('') || '<p class="muted-note">Нет шаблонов.</p>';
      $('admin-templates').querySelectorAll('[data-template]').forEach(b => b.addEventListener('click', async () => {
        try { await api('adminToggleTemplate', { templateId: Number(b.dataset.template) }); await loadAdmin(); }
        catch (e) { toast(e.message); }
      }));
      renderAdminUsers(d.users);
      $('admin-payments').innerHTML = d.payments.map(p => `
        <div class="admin-row"><div><b>${p.stars} ⭐ · ${p.generations} генераций</b><small>ID ${p.telegram_id} · ${new Date(p.created_at).toLocaleString('ru-RU')}</small></div></div>`).join('') || '<p class="muted-note">Платежей пока нет.</p>';
      $('admin-ledger').innerHTML = d.ledger.map(x => `
        <div class="admin-row"><div><b>${escapeHtml(x.operation)} · ${Number(x.delta) > 0 ? '+' : ''}${x.delta}</b><small>ID ${x.telegram_id} · ${new Date(x.created_at).toLocaleString('ru-RU')}</small></div></div>`).join('') || '<p class="muted-note">Операций пока нет.</p>';
    } catch (e) { toast(e.message); }
  }
  $('user-search').addEventListener('input', () => { if (state.adminData) renderAdminUsers(state.adminData.users); });
  $('refresh-admin').addEventListener('click', loadAdmin);
  $('change-balance').addEventListener('click', async () => {
    const telegramId = $('balance-user-id').value.trim();
    const amount = Number($('balance-amount').value);
    const operation = $('balance-operation').value;
    if (!/^\d+$/.test(telegramId) || !Number.isSafeInteger(amount) || amount < 0) return setStatus('balance-status', 'Проверь Telegram ID и количество.', 'error');
    try {
      const result = await api('adminChangeBalance', { telegramId, amount, operation });
      setStatus('balance-status', `Готово. Новый баланс: ${result.balance}.`, 'success');
      await loadAdmin();
    } catch (e) { setStatus('balance-status', e.message, 'error'); }
  });
  $('template-file').addEventListener('change', async () => {
    const file = $('template-file').files?.[0];
    if (!file) return;
    if (file.size > 2_000_000) { setStatus('admin-status', 'Файл больше 2 МБ.', 'error'); $('template-file').value = ''; return; }
    try {
      const text = await file.text();
      JSON.parse(text);
      $('template-json').value = text;
      if (!$('template-title').value.trim()) $('template-title').value = file.name.replace(/\.json$/i, '').replace(/[_-]+/g, ' ');
      setStatus('admin-status', `Файл ${file.name} загружен. Нажми «Добавить шаблон».`, 'success');
    } catch { setStatus('admin-status', 'Файл не является корректным JSON.', 'error'); }
  });

  $('add-template').addEventListener('click', async () => {
    try {
      setStatus('admin-status', 'Добавляю…');
      await api('adminAddTemplate', { title: $('template-title').value, lottie: $('template-json').value });
      setStatus('admin-status', 'Шаблон добавлен.', 'success');
      $('template-title').value = ''; $('template-json').value = '';
      await loadAdmin();
    } catch (e) { setStatus('admin-status', e.message, 'error'); }
  });
  updatePreview();
  load();
})();
