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

  function button(label, handler) {
    const element = document.createElement('button');
    element.type = handler ? 'button' : 'submit';
    element.textContent = label;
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
        identity();
      } catch (failure) {
        screen('Не удалось загрузить данные', '');
        button('Повторить', start);
        throw failure;
      }
    });
  }

  function identity() {
    screen('Как к вам обращаться?', 'Шаг 1 из 4 · Профиль', values => {
      Object.assign(state.profile, values);
      work();
    });
    field('display_name', 'Имя в профиле', state.profile.display_name, { max: 80 });
    field('city', 'Город', state.profile.city, { max: 100 });
    button('Далее');
  }

  function work() {
    screen('Работа и опыт', 'Шаг 2 из 4 · Профиль', async values => {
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
    screen('Какой ПВЗ настроить?', 'Шаг 3 из 4 · Пункты выдачи', ({ selection }) => {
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
    screen('Выберите маркетплейс', 'Шаг 3 из 4 · Пункты выдачи', ({ market }) => {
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
    screen(state.editing ? 'Редактирование ПВЗ' : 'Данные нового ПВЗ', 'Шаг 4 из 4 · ' + (markets[point.market] || 'ПВЗ'), async input => {
      Object.assign(point, input);
      await savePoint(point);
      window.dispatchEvent(new Event('edpvz-setup-point-saved'));
      finish(state.editing ? 'Изменения ПВЗ сохранены.' : 'ПВЗ добавлен.', true);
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
  }

  function finish(message, more = false) {
    screen('Настройка завершена', '');
    note(message);
    if (more) button('Настроить ещё ПВЗ', choosePoint);
    button('Готово', () => dialog.close());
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
  dialog.addEventListener('cancel', event => {
    if (busy) event.preventDefault();
  });
  close.addEventListener('click', () => dialog.close());
  document.querySelectorAll('[data-open-setup]').forEach(trigger => {
    trigger.addEventListener('click', () => {
      dialog.showModal();
      start();
    });
  });
})();
