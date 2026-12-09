(() => {
  const account = window.EdPVZAccount;
  const dialog = document.getElementById('setup-wizard');
  const form = document.getElementById('setup-form');
  const fields = document.getElementById('setup-fields');
  const actions = document.getElementById('setup-actions');
  const title = document.getElementById('setup-title');
  const progress = document.getElementById('setup-progress');
  const error = document.getElementById('setup-error');
  const close = document.getElementById('setup-close');
  const markets = {
    wb: 'Wildberries', ozon: 'Ozon', ym: 'Яндекс Маркет',
    avito: 'Авито', lamoda: 'Lamoda', cdek: 'СДЭК'
  };
  const pointSteps = [
    { id: 'passport', title: 'Паспорт ПВЗ', path: 'account/', query: { view: 'points', embedPoint: '1' },
      hint: 'Укажите часы работы и контакты. Здесь же можно заполнить данные помещения, вместимость, экономику, фотоальбом и аудиты.' },
    { id: 'team', title: 'Сотрудники и доступы', path: 'users/',
      hint: 'Найдите сотрудника по логину и отправьте приглашение. После принятия настройте роль и доступы.' },
    { id: 'access', title: 'Права доступа', path: 'account/', query: { setupView: 'access' },
      hint: 'Подтвердите заявки и задайте права действующих сотрудников этого ПВЗ.' },
    { id: 'staff-cards', title: 'Карточки сотрудников', path: 'operations/', hash: 'team',
      hint: 'Укажите имя, должность и рабочие сведения подтверждённых сотрудников.' },
    { id: 'calendar', title: 'График смен', path: 'control/',
      hint: 'Назначьте первые смены. Сотрудника без аккаунта можно добавить в календарь вручную и сразу задать график и ставку.' },
    { id: 'shift-control', title: 'Контроль смены', path: 'shift-control/',
      hint: 'Настройте отметки и фотоотчёты, которые команда должна отправлять в течение смены.' },
    { id: 'supplies', title: 'Расходники', path: 'consumables/',
      hint: 'Добавьте расходники, начальные остатки и минимальный запас по каждой позиции.' },
    { id: 'tasks', title: 'Задачи сотрудникам', path: 'tasks/',
      hint: 'Назначьте первые задачи, ответственных и сроки.' },
    { id: 'finance', title: 'Финансовый журнал', path: 'operations/', hash: 'finance',
      hint: 'Внесите первые доходы и расходы пункта, если ведёте их учёт в «Эд ПВЗ».' },
    { id: 'replacements', title: 'Биржа замен', path: 'operations/', hash: 'shifts',
      hint: 'Укажите дату, время и оплату смены, если нужно найти замену среди команды.' },
    { id: 'cameras', title: 'Видеонаблюдение', path: 'surveillance/',
      hint: 'Выберите своего провайдера и подключите камеру. Если форма провайдера предлагает выбор ПВЗ, укажите этот пункт.' }
  ];
  const roles = {
    '': 'Не указано', owner: 'Собственник ПВЗ',
    supervisor: 'Управляющий ПВЗ', employee: 'Сотрудник ПВЗ'
  };
  const profileFields = ['display_name', 'city', 'professional_role', 'specialization', 'bio'];
  const publicId = id => String(id).replace(/^(wb|ozon|ym|avito|lamoda|cdek):/, '');
  const own = userId => 'user_id=eq.' + encodeURIComponent(userId);
  let state;
  let submit;
  let busy = false;

  function screen(heading, step, handler) {
    dialog.classList.remove('setup-workspace');
    title.textContent = heading;
    progress.textContent = step;
    fields.replaceChildren();
    actions.replaceChildren();
    error.textContent = '';
    submit = handler;
    title.focus();
  }

  function note(text) {
    const p = document.createElement('p');
    p.textContent = text;
    fields.append(p);
  }

  function field(name, label, value, options = {}) {
    const wrapper = document.createElement('label');
    const control = document.createElement(options.choices ? 'select' : options.multiline ? 'textarea' : 'input');
    control.name = name;
    if (options.choices) {
      for (const [key, text] of options.choices) control.add(new Option(text, key));
    }
    control.value = value ?? '';
    control.required = !!options.required;
    if (options.max) control.maxLength = options.max;
    if (options.numeric) {
      control.inputMode = 'numeric';
      control.pattern = '[0-9]+';
      control.title = 'Введите только цифры';
    }
    wrapper.append(label, control);
    fields.append(wrapper);
  }

  function button(label, handler, primary = false) {
    const element = document.createElement('button');
    element.type = handler ? 'button' : 'submit';
    element.textContent = label;
    if (primary) element.classList.add('setup-primary');
    if (handler) element.addEventListener('click', handler);
    actions.append(element);
  }

  async function run(operation) {
    if (busy) return;
    busy = true;
    form.setAttribute('aria-busy', 'true');
    for (const control of form.elements) control.disabled = true;
    error.textContent = '';
    try {
      await operation();
    } catch (failure) {
      error.textContent = failure.status === 409
        ? 'ПВЗ с таким ID уже добавлен. Проверьте номер пункта.'
        : failure.message || 'Не удалось сохранить данные. Повторите попытку.';
    } finally {
      busy = false;
      form.removeAttribute('aria-busy');
      for (const control of form.elements) control.disabled = false;
    }
  }

  async function start() {
    state = null;
    screen('Мастер настройки', '');
    note('Загружаем данные аккаунта…');
    await run(async () => {
      try {
        const session = await account.ensure();
        if (!session?.user) {
          screen('Войдите в «Эд ПВЗ»', '');
          note('Профиль и пункты выдачи сохраняются в вашем аккаунте.');
          const link = document.createElement('a');
          link.href = './apps/account/';
          link.textContent = 'Войти в аккаунт';
          actions.append(link);
          return;
        }
        const userId = session.user.id;
        const [profiles, details, points] = await Promise.all([
          account.readTable('edpvz_profiles?select=role&' + own(userId)),
          account.readTable('edpvz_profile_details?select=' + profileFields.join(',') + '&' + own(userId)),
          account.readTable('edpvz_points?select=point_id,market,name,address,ozon_customer_number&owner_id=eq.' + encodeURIComponent(userId) + '&order=name.asc')
        ]);
        if (account.user?.id !== userId) throw Error('Аккаунт изменился. Откройте мастер заново.');
        const original = details[0] || {};
        state = { userId, original, profile: { ...original }, points, canAdd: profiles[0]?.role === 'owner' || points.length > 0 };
        const checkpoint = readCheckpoint();
        const point = checkpoint && points.find(item => item.point_id === checkpoint.pointId);
        if (point) {
          screen('Продолжить настройку?', '');
          note(point.name || 'ПВЗ № ' + publicId(point.point_id));
          button('Настроить профиль или другой ПВЗ', identity);
          button('Продолжить', () => beginPointSetup(point, checkpoint));
        } else identity();
      } catch (failure) {
        screen('Не удалось загрузить данные', '');
        button('Повторить', start);
        throw failure;
      }
    });
  }

  function identity() {
    screen('Как к вам обращаться?', 'Профиль · 1 из 2', values => {
      Object.assign(state.profile, values);
      work();
    });
    field('display_name', 'Имя в профиле', state.profile.display_name, { max: 80 });
    field('city', 'Город', state.profile.city, { max: 100 });
    button('Далее');
  }

  function work() {
    screen('Работа и опыт', 'Профиль · 2 из 2', async values => {
      Object.assign(state.profile, values);
      const changed = Object.fromEntries(profileFields
        .filter(key => (state.profile[key] || '') !== (state.original[key] || ''))
        .map(key => [key, key === 'professional_role' ? state.profile[key] || null : state.profile[key]]));
      if (Object.keys(changed).length) {
        await account.saveSetupProfile(state.userId, changed);
        Object.assign(state.original, changed);
      }
      choosePoint();
    });
    field('professional_role', 'Кем вы работаете', state.profile.professional_role, { choices: Object.entries(roles) });
    field('specialization', 'Чем занимаетесь', state.profile.specialization, { max: 120 });
    field('bio', 'О себе', state.profile.bio, { multiline: true, max: 600 });
    button('Назад', () => {
      Object.assign(state.profile, values());
      identity();
    });
    button('Сохранить профиль');
  }

  function choosePoint() {
    screen('Какой ПВЗ настроить?', 'Пункт выдачи', ({ selection }) => {
      const existing = state.points.find(point => point.point_id === selection);
      state.point = existing ? { ...existing } : { market: 'wb' };
      state.editing = Boolean(existing);
      if (state.editing) pointDetails();
      else chooseMarket();
    });
    button('Назад', work);
    if (!state.canAdd) {
      note('Добавлять и редактировать ПВЗ в мастере может собственник пункта.');
      button('Завершить', () => finish('Профиль сохранён.'));
      return;
    }
    field('selection', 'Пункт выдачи', '', { choices: [
      ['', 'Добавить новый ПВЗ'],
      ...state.points.map(point => [point.point_id, (point.name || ('ПВЗ № ' + publicId(point.point_id))) + ' · ' + (markets[point.market] || point.market)])
    ] });
    button('Пропустить', () => finish('Профиль сохранён.'));
    button('Далее');
  }

  function chooseMarket() {
    screen('Выберите маркетплейс', 'Пункт выдачи', ({ market }) => {
      if (state.point.market !== market) state.point = {};
      state.point.market = market;
      pointDetails();
    });
    field('market', 'Маркетплейс', state.point.market, { choices: Object.entries(markets) });
    button('Назад', choosePoint);
    button('Далее');
  }

  function pointDetails() {
    const point = state.point;
    screen(state.editing ? 'Редактирование ПВЗ' : 'Данные нового ПВЗ', 'Пункт выдачи · ' + (markets[point.market] || 'ПВЗ'), async input => {
      Object.assign(point, input);
      await savePoint(point);
      window.dispatchEvent(new Event('edpvz-setup-point-saved'));
      beginPointSetup(state.points.find(item => item.point_id === point.point_id));
    });
    if (state.editing) note('ПВЗ № ' + publicId(point.point_id));
    else field('external_id', point.market === 'ozon' ? 'ID пункта в Турбо ПВЗ' : 'ID пункта',
      point.external_id, { required: true, numeric: ['wb', 'ozon'].includes(point.market), max: 64 });
    field('name', 'Название пункта', point.name, { max: 160 });
    field('address', 'Адрес', point.address, { max: 300 });
    if (point.market === 'ozon') {
      field('ozon_customer_number', 'Клиентский номер Ozon (если есть)', point.ozon_customer_number, { numeric: true, max: 64 });
    }
    button('Назад', () => {
      Object.assign(point, values());
      if (state.editing) choosePoint();
      else chooseMarket();
    });
    button('Сохранить ПВЗ');
  }

  async function savePoint(point) {
    const { userId, points } = state;
    const changes = {
      name: point.name,
      address: point.address || null,
      ...(point.market === 'ozon' && { ozon_customer_number: point.ozon_customer_number || null })
    };
    if (state.editing) {
      const original = points.find(item => item.point_id === point.point_id);
      for (const key of Object.keys(changes)) {
        if ((original[key] || '') === (changes[key] || '')) delete changes[key];
      }
      if (Object.keys(changes).length) await account.updateSetupPoint(userId, point.point_id, changes);
      Object.assign(original, changes);
      return;
    }
    const id = point.external_id;
    if (!id) throw Error('Укажите ID пункта.');
    if (points.some(item => item.market === point.market && publicId(item.point_id) === id)) {
      throw Error('Этот пункт уже есть в списке «Мои ПВЗ». Выберите его для редактирования.');
    }
    const point_id = point.market === 'wb' && !points.some(item => item.point_id === id) ? id : point.market + ':' + id;
    const record = { ...changes, point_id, market: point.market };
    await account.createPoint({ ...record, owner_id: userId });
    points.push(record);
    point.point_id = record.point_id;
  }

  const checkpointKey = () => 'edpvz-setup-progress-v2:' + state.userId;

  function readCheckpoint() {
    try {
      return JSON.parse(localStorage.getItem(checkpointKey()));
    } catch {
      return null;
    }
  }

  function storeCheckpoint() {
    try {
      localStorage.setItem(checkpointKey(), JSON.stringify(state.checkpoint));
    } catch {
      // The portal forms save their data independently of this bookmark.
    }
  }

  function beginPointSetup(point, checkpoint) {
    state.point = point;
    state.steps = pointSteps.filter(step => step.id !== 'calendar' || ['wb', 'ozon', 'ym'].includes(point.market));
    state.checkpoint = checkpoint || { pointId: point.point_id, step: state.steps[0].id, reviewed: [], skipped: [] };
    const index = state.steps.findIndex(step => step.id === state.checkpoint.step);
    showPointStep(state.checkpoint.step === 'summary' ? state.steps.length : Math.max(0, index));
  }

  function showPointStep(index) {
    if (account.user?.id !== state.userId) {
      screen('Аккаунт изменился', '');
      note('Откройте мастер заново, чтобы продолжить в текущем аккаунте.');
      button('Закрыть', () => dialog.close());
      return;
    }
    const step = state.steps[index];
    state.checkpoint.step = step?.id || 'summary';
    storeCheckpoint();
    if (!step) {
      reviewSetup();
      return;
    }
    screen(step.title, 'Настройка ПВЗ · ' + (index + 1) + ' из ' + state.steps.length);
    dialog.classList.add('setup-workspace');
    note(state.point.name || 'ПВЗ № ' + publicId(state.point.point_id));
    note(step.hint + ' Сохраняйте изменения кнопками в форме.');
    const url = new URL('./apps/' + step.path, location.href);
    url.search = new URLSearchParams({ ...step.query, setup: '1', point: state.point.point_id });
    url.hash = step.hash || '';
    const frame = document.createElement('iframe');
    frame.title = step.title;
    frame.src = url.href;
    fields.append(frame);

    button('Назад', () => leavePointStep(index ? () => showPointStep(index - 1) : reviewSetup));
    button('К списку шагов', () => leavePointStep(reviewSetup));
    button('Пропустить', () => leavePointStep(() => advance(false)));
    button('Далее', () => leavePointStep(() => advance(true)), true);
    function advance(reviewed) {
      for (const key of ['reviewed', 'skipped']) {
        state.checkpoint[key] = state.checkpoint[key].filter(id => id !== step.id);
      }
      state.checkpoint[reviewed ? 'reviewed' : 'skipped'].push(step.id);
      showPointStep(index + 1);
    }
  }

  function leavePointStep(next) {
    let beforeLeave;
    try {
      beforeLeave = fields.querySelector('iframe')?.contentWindow?.EdPVZSetupFrame?.beforeLeave;
    } catch {
      // A linked provider may be on another origin.
    }
    if (!beforeLeave) {
      next();
      return;
    }
    run(async () => {
      await beforeLeave();
      if (dialog.open) next();
    });
  }

  function reviewSetup() {
    const { checkpoint, steps } = state;
    screen('Настройка ПВЗ', state.point.name || 'ПВЗ № ' + publicId(state.point.point_id));
    note('Список шагов. К любому из них можно вернуться.');
    const list = document.createElement('ul');
    list.className = 'setup-step-list';
    for (const [index, step] of steps.entries()) {
      const row = document.createElement('li');
      const open = document.createElement('button');
      open.type = 'button';
      open.textContent = step.title;
      open.onclick = () => showPointStep(index);
      const status = document.createElement('small');
      status.textContent = checkpoint.reviewed.includes(step.id) ? 'Просмотрен'
        : checkpoint.skipped.includes(step.id) ? 'Пропущен' : 'Впереди';
      row.append(open, status);
      list.append(row);
    }
    fields.append(list);
    button('Другой ПВЗ', choosePoint);
    button('Готово', () => dialog.close(), true);
  }

  function finish(message) {
    screen('Настройка профиля', '');
    note(message);
    button('Готово', () => dialog.close(), true);
  }

  function values() {
    return Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, value.trim()]));
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    if (submit && !busy) {
      const draft = values();
      run(() => submit(draft));
    }
  });
  window.addEventListener('edpvz-auth-changed', () => {
    if (dialog.open && state && account.user?.id !== state.userId) {
      state = null;
      dialog.close();
    }
  });
  dialog.addEventListener('close', () => {
    if (!dialog.open) fields.replaceChildren();
  });
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    if (!busy) leavePointStep(() => dialog.close());
  });
  close.addEventListener('click', () => leavePointStep(() => dialog.close()));
  document.querySelectorAll('[data-open-setup]').forEach(trigger => {
    trigger.addEventListener('click', () => {
      dialog.showModal();
      start();
    });
  });
})();
