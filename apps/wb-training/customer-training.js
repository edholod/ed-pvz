'use strict';

window.customerTraining = (() => {
  const home = document.querySelector('#wb-home');
  const nav = home.querySelector('nav');
  const landing = home.querySelector(':scope > article');
  const phone = landing.querySelector('input');
  const customer = { phone: '2486', qr: 'WB-TRAINING-2486', cell: '305' };
  const products = [
    { shk: '10000000000', name: 'Куртка демисезонная', returnable: true },
    { shk: '30000000000', name: 'Кроссовки', returnable: true },
    { shk: '60000000000', name: 'Наушники', returnable: false },
  ];
  const outcomes = {
    pending: 'Ожидает проверки',
    checked: 'Проверен',
    issue: 'К выдаче',
    refuse: 'К отказу',
    issued: 'Выдан',
    refused: 'Отказ при выдаче',
    returned: 'Возврат принят',
  };

  const issue = document.createElement('section');
  const returns = document.createElement('section');
  issue.className = returns.className = 'customer-training';
  issue.innerHTML = `
    <h1>Выдача</h1>
    <div data-order hidden>
      <h2>Заказ учебного клиента · ячейка ${customer.cell}</h2>
      <p>Отсканируйте каждый товар, затем выберите «Выдать» или «Отказ».</p>
      <ol></ol>
      <div class="customer-actions">
        <button type="button" data-finish data-primary>Завершить выдачу</button>
        <button type="button" data-reset>Начать заново</button>
      </div>
    </div>
    <p role="status"></p>`;
  returns.innerHTML = `
    <h1>Возврат</h1>
    <h2>Возврат от клиента</h2>
    <p>Отсканируйте ШК выданного товара, чтобы проверить, можно ли его вернуть.</p>
    <form>
      <input name="shk" aria-label="Штрихкод товара" inputmode="numeric" required>
      <button data-primary>Проверить товар</button>
    </form>
    <p role="status"></p>
    <button type="button" data-accept data-primary hidden>Принять возврат</button>
    <h2>История учебных возвратов</h2>
    <ol></ol>`;
  home.append(issue, returns);
  const lookup = document.createElement('form');
  phone.before(lookup);
  phone.name = 'phone';
  const find = document.createElement('button');
  find.textContent = 'Найти клиента';
  find.className = 'purple';
  const demo = document.createElement('button');
  demo.type = 'button';
  demo.textContent = 'Учебный клиент';
  const help = document.createElement('p');
  help.textContent = 'Тестовый номер заканчивается на 2486. QR-код доступен в учебном сканере.';
  const lookupStatus = document.createElement('p');
  lookupStatus.setAttribute('role', 'status');
  lookup.append(phone, find, demo, help, lookupStatus);

  const order = issue.querySelector('[data-order]');
  const finish = issue.querySelector('[data-finish]');
  const accept = returns.querySelector('[data-accept]');
  const states = new Map();
  let identified = false;
  let completed = false;
  let candidate;
  let activeTab = 'Выдача';

  function message(panel, text) {
    panel.querySelector('[role=status]').textContent = text;
  }

  function renderOrder() {
    order.hidden = !identified;
    const list = order.querySelector('ol');
    list.replaceChildren();
    for (const product of products) {
      const state = states.get(product.shk) ?? 'pending';
      const row = document.createElement('li');
      row.innerHTML = `<div><strong>${product.name}</strong><small>${product.shk} · ${outcomes[state]}</small></div>`;
      if (!completed) {
        for (const [value, label] of [['issue', 'Выдать'], ['refuse', 'Отказ']]) {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = label;
          button.disabled = state === 'pending';
          button.setAttribute('aria-pressed', String(value === state));
          button.setAttribute('aria-label', label + ' — ' + product.name);
          if (value === state) button.dataset.primary = '';
          button.onclick = () => {
            states.set(product.shk, value);
            renderOrder();
          };
          row.append(button);
        }
      }
      list.append(row);
    }
    finish.hidden = completed;
    finish.disabled = !products.every(({shk}) => ['issue', 'refuse'].includes(states.get(shk)));
  }

  function identify(code) {
    if (code !== customer.phone && code !== customer.qr) {
      message(landing, 'Учебный клиент не найден. Используйте номер 2486 или учебный QR-код.');
      return;
    }
    identified = true;
    message(landing, '');
    open(activeTab);
    message(issue, completed ? 'Заказ уже обработан.' : `Клиент найден. Ячейка ${customer.cell}.`);
    renderOrder();
  }

  function checkReturn(code) {
    candidate = undefined;
    accept.hidden = true;
    const product = products.find(({shk}) => shk === code);
    const state = states.get(code);
    if (!product) return message(returns, 'Товар не найден в учебном заказе.');
    if (state === 'returned') return message(returns, 'Возврат этого товара уже принят.');
    if (state !== 'issued') return message(returns, 'Товар не был выдан клиенту.');
    if (!product.returnable) return message(returns, 'Возврат из дома недоступен для этого учебного товара.');
    candidate = product;
    message(returns, product.name + ' · можно принять возврат.');
    accept.hidden = false;
  }

  lookup.onsubmit = event => {
    event.preventDefault();
    identify(event.currentTarget.elements.phone.value.trim());
  };
  demo.onclick = () => identify(customer.qr);
  finish.onclick = () => {
    if (completed || finish.disabled) return;
    for (const [shk, state] of states) {
      states.set(shk, state === 'issue' ? 'issued' : 'refused');
    }
    completed = true;
    const issued = [...states.values()].filter(state => state === 'issued').length;
    message(issue, `Выдано: ${issued}. Отказов: ${products.length - issued}.`);
    if (issued) trainingAudio.play('woman/thanks_for_order_rate_pickpoint', {setting: 'phrase-0'});
    renderOrder();
  };
  issue.querySelector('[data-reset]').onclick = () => {
    states.clear();
    identified = completed = false;
    candidate = undefined;
    accept.hidden = true;
    returns.querySelector('ol').replaceChildren();
    returns.querySelector('form').reset();
    lookup.reset();
    open(activeTab);
    message(returns, '');
    message(issue, '');
    renderOrder();
  };
  returns.querySelector('form').onsubmit = event => {
    event.preventDefault();
    checkReturn(event.currentTarget.elements.shk.value.trim());
  };
  returns.querySelector('[name=shk]').oninput = () => {
    candidate = undefined;
    accept.hidden = true;
    message(returns, '');
  };
  accept.onclick = () => {
    if (!candidate || states.get(candidate.shk) !== 'issued') return;
    states.set(candidate.shk, 'returned');
    const row = document.createElement('li');
    row.textContent = `${candidate.name} · ${candidate.shk} · Возврат принят`;
    returns.querySelector('ol').append(row);
    trainingAudio.play('woman/return_accepted', {setting: 'phrase-2-3'});
    checkReturn(candidate.shk);
    renderOrder();
  };

  function open(label) {
    activeTab = label;
    issue.hidden = label !== 'Выдача' || !identified;
    returns.hidden = label !== 'Возврат';
  }

  nav.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button?.matches('.tab, .shipment')) return;
    open(button.getAttribute('aria-label'));
    if (activeTab === 'Выдача' || activeTab === 'Возврат') {
      nav.querySelectorAll('.tab').forEach(tab => tab.classList.toggle('active', tab === button));
    }
  });
  nav.querySelector('[aria-label="Возврат"] .nav-badge')?.remove();
  open('Выдача');

  function scanContext() {
    if (!returns.hidden) return { panel: returns, options: products.map(({shk, name}) => [shk, name]), scan: checkReturn };
    if (activeTab !== 'Выдача') return null;
    if (!identified || completed) {
      return { panel: identified ? issue : landing, options: [[customer.qr, 'QR учебного клиента']], scan: identify };
    }
    return {
      panel: issue,
      options: products.map(({shk, name}) => [shk, name]),
      scan(code) {
        const product = products.find(({shk}) => shk === code || String(200000000000 + Number(shk)) === code);
        if (!product) {
          message(issue, 'Товар не найден в заказе.');
          return;
        }
        if (!states.has(product.shk)) states.set(product.shk, 'checked');
        message(issue, product.name + ' · товар проверен.');
        trainingAudio.play('success_sound', {setting: 'phrase-6'});
        renderOrder();
      },
    };
  }

  return { scanContext };
})();
