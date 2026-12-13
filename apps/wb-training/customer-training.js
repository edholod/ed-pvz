'use strict';

window.customerTraining = (() => {
  const home = document.querySelector('#wb-home');
  const nav = home.querySelector('nav');
  const landing = home.querySelector(':scope > article');
  const phone = landing.querySelector('input');
  const issueCatalog = ['Куртка', 'Футболка', 'Кроссовки', 'Джинсы', 'Рюкзак', 'Наушники', 'Чайник', 'Толстовка', 'Часы']
    .map((name, i) => ({
      name, shk: String((i + 1) * 10000000000),
      returnable: ![5, 6, 8].includes(i), check: [1, 3, 7].includes(i),
      price: [2490, 690, 1890, 2290, 1290, 990, 1590, 1790, 549][i],
    }));
  const customers = [
    {phone: '2486', qr: 'WB-TRAINING-2486', cell: '284', star: true, items: [0, 2, 5]},
    {phone: '2497', qr: 'WB-TRAINING-2497', cell: '297', star: true, items: [1, 7]},
    {phone: '2351', qr: 'WB-TRAINING-2351', cell: '351', star: true, items: [3]},
    {phone: '2452', qr: 'WB-TRAINING-2452', cell: '252', items: [4]},
    {phone: '2462', qr: 'WB-TRAINING-2462', cell: '162', items: [8]},
    {phone: '2181', qr: '100189320001', cell: '181', courier: true, items: [6, 8]},
  ];
  let customer = customers[0];
  let products = customer.items.map(i => issueCatalog[i]);
  let bags = [], handoverMenu = '', bannerHidden = false, rating = 0, ratingDone = false, completedAmount = 0;
  const sessions = new Map();
  const queuedClients = new Set();
  const completedClients = new Set();
  const clientForCode = code => customers.find(c => c.phone === code || c.qr === code);

  const issue = document.createElement('section');
  const returns = document.createElement('section');
  issue.className = returns.className = 'customer-training';
  issue.classList.add('handover-training');
  issue.innerHTML = '<div data-order hidden></div><p role="status"></p>';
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
  const lookupStatus = document.createElement('p');
  lookupStatus.setAttribute('role', 'status');
  lookup.append(phone, find, lookupStatus);

  const order = issue.querySelector('[data-order]');
  const accept = returns.querySelector('[data-accept]');
  let states = new Map();
  const issuedStates = new Map();
  let identified = false;
  let completed = false;
  let courierLessonStep = null;
  let customerLessonScanning = false;
  let customerHandoverStep = null;
  let courierReview = '';
  let courierRatingHint;
  let candidate;
  let activeTab = 'Выдача'; let scanNotice='', scanError=false, special=true, unpaidOnly=false; const scannedOrder=[];

  function message(panel, text) {
    panel.querySelector('[role=status]').textContent = text;
  }

  const handoverColors = ['графитовый', 'белый', 'серый', 'синий', 'чёрный', 'чёрный', 'серебристый', 'лиловый', 'чёрный'];
  const handoverSizes = ['48', 'M', '42', '32', '0', '0', '0', 'M', '0'];

  function isPrepaid(product) {
    return customer.phone === '2486' && product.shk === '60000000000';
  }

  function issuePicture(product) {
    const index = issueCatalog.indexOf(product);
    return '<span class="ho-product-photo" role="img" style="--photo-x:' + (index % 3) * 50 + '%;--photo-y:' + Math.floor(index / 3) * 50 + '%" aria-label="' + product.name + '"></span>';
  }

  function showIssueDetail(product) {
    const index = issueCatalog.indexOf(product);
    const barcode = 200000000000 + Number(product.shk);
    const price = new Intl.NumberFormat('ru-RU').format(product.price) + ' ₽';
    const received = new Date(Date.now() - 86400000).toLocaleString('ru-RU').replace(',', ' в');
    const copy = code => '<button class="ho-copy" type="button" data-detail-copy="' + code + '" aria-label="Скопировать"><img src="copy.svg" alt=""></button>';
    const dialog = document.createElement('dialog');
    dialog.className = 'ho-modal ho-detail-modal';
    dialog.innerHTML = '<div class="ho-detail-photo">' + issuePicture(product) + '<span class="ho-badge ' + (product.returnable ? 'ho-returnable' : 'ho-nonreturnable') + '"><img src="' + (product.returnable ? 'return-arrow.svg' : 'no-return.svg') + '" alt="' + (product.returnable ? 'Возвратный товар' : 'Невозвратный товар') + '"></span><span class="ho-photo-counter">1/1</span></div>' +
      '<section class="ho-detail-data"><button class="ho-close" aria-label="Закрыть">×</button><span class="ho-detail-status ' + (isPrepaid(product) ? 'ho-paid' : '') + '">' + (isPrepaid(product) ? 'Оплачен' : 'Не оплачен') + '</span>' +
      '<p><label>Время приёмки:</label> ' + received + '</p><p><label>Ячейка:</label> ' + customer.cell + '　<label>Штрихкод:</label> ' + product.shk + ' ' + copy(product.shk) + '</p>' +
      '<p class="ho-detail-price"><img src="wallet.svg" alt=""> ' + price + '</p><p>' + product.name + '</p><p><label>Размер:</label> ' + handoverSizes[index] + '</p>' +
      '<p><label>Цвет:</label> ' + handoverColors[index] + '</p><p><label>Баркод:</label> ' + barcode + ' ' + copy(barcode) + '</p><p><label>Комплектация:</label> 1 шт.</p></section>';
    dialog.querySelector('.ho-close').onclick = () => dialog.close();
    dialog.querySelectorAll('[data-detail-copy]').forEach(button => {
      button.onclick = () => navigator.clipboard?.writeText(button.dataset.detailCopy).catch(() => {});
    });
    dialog.addEventListener('close', () => dialog.remove(), {once: true});
    document.body.append(dialog);
    dialog.showModal();
  }

  function issueRail() {
    return '<div class="ho-clients" role="navigation" aria-label="Учебные заказы">' +
      '<button data-handover="next" class="ho-add-client"><img src="add-user.svg" alt="Добавить клиента"></button>' +
      [...queuedClients].map(c => '<button data-handover="order:' + c.phone + '" class="' + (c === customer ? 'active' : '') + '">' +
        (c.courier ? '<img src="courier-backpack.svg" alt="Курьер">' : c.star ? '<span class="ho-rail-star"><img src="vip.png" alt="Клиент со звёздочкой"></span>' : '') +
        c.cell + '<sup>' + c.items.length + '</sup></button>').join('') + '</div>';
  }

  let lessonScanHint;
  function showCourierScanWarning() {
    const dialog = document.querySelector('#courier-scan-warning');
    if (dialog.open) return;
    const message = dialog.querySelector('p');
    const acknowledge = dialog.querySelector('button');
    dialog.addEventListener('cancel', event => event.preventDefault());
    dialog.showModal();
    typeLessonText(message, () => {
      acknowledge.hidden = false;
      acknowledge.focus();
    });
    acknowledge.addEventListener('click', () => {
      courierLessonStep = 'handover';
      home.inert = false;
      dialog.close();
      renderOrder();
    }, {once: true});
  }

  function renderOrder() {
    order.hidden = !identified;
    const remaining=products.filter(p=>!states.has(p.shk));
    if (!identified) return;
    const courierPreparation = customer.courier && courierLessonStep === 'scan';
    const guidedPreparation = courierPreparation || customerLessonScanning;
    if ((!remaining.length && !courierPreparation) || (customer.courier && !courierPreparation) || completed) {
      if (customerLessonScanning) {
        customerLessonScanning = false;
        customerHandoverStep = 'refuse';
        home.inert = false;
      }
      renderHandover();
      return;
    }
    const done=products.length-remaining.length;
    const unpaidRemaining=remaining.filter(p=>!isPrepaid(p));
    const visibleRemaining=unpaidOnly?unpaidRemaining:remaining;
    const card=(p,actions)=>`<article class="it-card"><div class="it-photo">${issuePicture(p)}<button data-detail="${p.shk}" aria-label="Увеличить"><span class="it-zoom"></span></button></div><div><strong>${p.shk.slice(0,-4)} <b>${p.shk.slice(-4)}</b></strong> <button data-copy-it="${p.shk}"><img src="copy.svg"></button><p>${p.name}</p><p>Размер: 0</p><p>Баркод: ${200000000000+Number(p.shk)} <button data-copy-it="${200000000000+Number(p.shk)}"><img src="copy.svg"></button></p><p>Комплектация: -</p><span class="it-tag">${p.check ? "Проверьте до примерки" : "Не требует проверки"}</span>${actions?'<div class="it-actions"><button data-skip="'+p.shk+'" '+(p.check?'disabled':'')+'>Не сканировать</button><button data-missing="'+p.shk+'">Не могу найти</button></div>':''}</div></article>`;
    order.innerHTML=`${issueRail()}<div class="it-grid"><section><div class="it-heading">${courierPreparation ? "Выдача заказа курьеру" : "Отсканируйте товары перед примеркой"}: <b>${done} из ${products.length}</b></div>${!courierPreparation && special && !products.some(p => p.check)?'<div class="it-info"><button data-dismiss-it>×</button><b><i class="it-info-icon">i</i> Особые условия проверки товаров</b><p>Товары в этом заказе не надо проверять до примерки</p></div>':''}<div class="it-cell">Ячейка: <strong>${customer.cell}</strong></div>${guidedPreparation ? '<div data-lesson-hint></div>' : ''}${scanNotice?'<div class="it-notice '+(scanError?'error':'')+'">'+scanNotice+'</div>':''}<div class="it-list">${scannedOrder.length?scannedOrder.slice().reverse().map(p=>card(p,false)).join(''):'<div class="it-qr-area"><div class="rw-prep-qr"><img src="good_qr.svg"><span></span></div></div>'}</div></section><section><h2>Список товаров для сканирования:</h2>${!courierPreparation && unpaidRemaining.length ? '<div class="it-unpaid">Есть неоплаченные товары</div>' : ''}<div class="it-tabs"><button data-filter-it="all" class="${!unpaidOnly?'selected':''}">Все товары (${remaining.length})</button>${courierPreparation ? '' : `<button data-filter-it="unpaid" class="${unpaidOnly?'selected':''}">Неоплаченные (${unpaidRemaining.length})</button>`}</div><div class="it-list">${visibleRemaining.map(p=>card(p,true)).join('')}</div><button data-skip-all class="it-next" ${remaining.every(p => p.check) ? "disabled" : ""}>${remaining.length?'Пропустить все':'Продолжить'}</button></section></div>`;
    if (guidedPreparation) {
      home.inert = true;
      const hintSlot = order.querySelector('[data-lesson-hint]');
      const text = courierPreparation
        ? 'Ячейка 181. Сходи на склад, найди эту ячейку и принеси все товары. Каждый товар необходимо отсканировать.'
        : 'Ячейка 284. Сходи на склад и найди эту ячейку, вынеси все товары и отсканируй каждый, чтобы случайно не выдать лишнее или что-то не донести.';
      if (lessonScanHint?.getAttribute('aria-label') !== text) {
        lessonScanHint = document.createElement('p');
        lessonScanHint.className = 'courier-scan-hint';
        lessonScanHint.setAttribute('aria-label', text);
        hintSlot.append(lessonScanHint);
        typeLessonText(lessonScanHint, () => {});
      } else {
        hintSlot.append(lessonScanHint);
      }
      order.onclick = null;
      if (courierPreparation && !remaining.length) showCourierScanWarning();
      return;
    }
    order.onclick=e=>{const t=e.target.closest('button');if(!t)return;const d=t.dataset;if(d.handover==='next'){identified=false;open(activeTab)}else if(d.handover?.startsWith('order:')){identify(d.handover.slice(6))}else if(d.dismissIt!==undefined){special=false;renderOrder()}else if(d.filterIt){unpaidOnly=d.filterIt==='unpaid';renderOrder()}else if(d.copyIt){navigator.clipboard?.writeText(d.copyIt)}else if(d.skip||d.missing){const p=products.find(p=>p.shk===(d.skip||d.missing));states.set(p.shk,d.skip?'checked':'missing');if(d.missing)handoverMenu=p.shk;if(d.skip)scannedOrder.push(p);renderOrder()}else if(d.skipAll!==undefined){remaining.filter(p=>!p.check).forEach(p=>states.set(p.shk,'checked'));renderOrder()}else if(d.detail){showIssueDetail(products.find(p=>p.shk===d.detail));}};
  }

  const customerLessonBadges = {
    check: {
      selector: '.ho-can-skip',
      label: 'Не требует проверки',
      text: 'Это значит, что клиент может вернуть из примерочной товар с браком или без, но вещь должна соответствовать карточке товара (Комплектность, цвет, размер, производитель)\nЕсли этого синего значка нет, значит возврат брака также возможна только через заявку в личном кабинете клиента.',
    },
    returnable: {
      selector: '.ho-card:has([data-handover="refuse:30000000000"]) .ho-returnable',
      label: 'Возвратный товар',
      text: 'Это значит что товар возвратный. Если клиент его выкупит, то он сможет в течении 14 дней сдать его обратно без заявки и без брака.',
    },
    nonreturnable: {
      selector: '.ho-nonreturnable',
      label: 'Невозвратный товар',
      text: 'Это значит что товар невозвратный. Если клиент его выкупает, то вернуть товар можно только через заявку в его личном кабинете в течении 365 дней. После одобрения заявки у него будет 14 дней на возврат.',
    },
    unpaid: {
      selector: '.ho-unpaid:not(.ho-paid)',
      label: 'Не оплачен',
      text: 'Обрати внимание, если товар не оплачен - нельзя отпускать клиента, пока оплата не пройдет!',
    },
  };
  const reviewedCustomerBadges = new Set();

  function customerBadgeTargets(key) {
    const matches = [...order.querySelectorAll(customerLessonBadges[key].selector)];
    return key === 'unpaid' ? matches : matches.slice(0, 1);
  }

  function showCustomerBadgeHelp(key, trigger) {
    const lesson = customerLessonBadges[key];
    const dialog = document.createElement('dialog');
    dialog.className = 'courier-lesson-dialog customer-badge-dialog';
    dialog.setAttribute('aria-label', lesson.label);
    const message = document.createElement('p');
    message.setAttribute('aria-label', lesson.text);
    message.tabIndex = -1;
    message.autofocus = true;
    const acknowledge = document.createElement('button');
    acknowledge.type = 'button';
    acknowledge.textContent = 'Буду знать, спасибо!';
    acknowledge.hidden = true;
    dialog.append(message, acknowledge);

    for (const badge of customerBadgeTargets(key)) {
      const bounds = badge.getBoundingClientRect();
      if (badge !== trigger && (bounds.bottom <= 0 || bounds.top >= innerHeight)) continue;
      const style = getComputedStyle(badge);
      const highlight = badge.cloneNode(true);
      highlight.removeAttribute('data-handover');
      highlight.removeAttribute('role');
      highlight.removeAttribute('tabindex');
      highlight.classList.remove('customer-lesson-mark');
      highlight.querySelector('.ho-badge-tooltip')?.remove();
      highlight.classList.add('customer-badge-spotlight');
      highlight.setAttribute('aria-hidden', 'true');
      Object.assign(highlight.style, {
        left: bounds.left + 'px', top: bounds.top + 'px',
        width: bounds.width + 'px', height: bounds.height + 'px',
        background: style.background, color: style.color, font: style.font,
      });
      dialog.append(highlight);
    }

    dialog.addEventListener('cancel', event => event.preventDefault());
    acknowledge.addEventListener('click', () => {
      reviewedCustomerBadges.add(key);
      if (reviewedCustomerBadges.size === Object.keys(customerLessonBadges).length) customerHandoverStep = 'payment';
      dialog.close();
      dialog.remove();
      renderHandover();
    }, {once: true});
    document.body.append(dialog);
    dialog.showModal();
    typeLessonText(message, () => {
      acknowledge.hidden = false;
      acknowledge.focus();
    });
  }

  function restrictCustomerHandover() {
    const targets = new Set();
    if (customerHandoverStep === 'refuse') targets.add(order.querySelector('[data-handover="refuse:30000000000"]'));
    if (customerHandoverStep === 'payment') targets.add(order.querySelector('[data-handover="finish"]'));

    const explain = customerHandoverStep === 'badges';
    if (explain || customerHandoverStep === 'refuse') {
      for (const [key, lesson] of Object.entries(customerLessonBadges)) {
        if (reviewedCustomerBadges.has(key)) continue;
        const badges = customerBadgeTargets(key);
        badges[0]?.classList.add('customer-lesson-mark');
        if (!explain) continue;
        for (const target of badges) {
          target.dataset.handover = 'explain:' + key;
          target.setAttribute('role', 'button');
          target.setAttribute('aria-label', lesson.label);
          target.tabIndex = 0;
          target.classList.add('customer-lesson-explain');
          targets.add(target);
        }
      }
    }

    for (const element of order.querySelectorAll('button,[tabindex="0"]')) {
      element.inert = !targets.has(element);
      if (!explain && targets.has(element)) element.classList.add('customer-lesson-action');
    }
    const hint = order.querySelector('.customer-handover-hint');
    if (hint) typeLessonText(hint, () => {});
    targets.values().next().value?.focus({preventScroll: true});
  }

  function renderHandover() {
    const courier = customer.courier;
    const guidedHandover = courier && courierLessonStep === 'handover';
    const guidedRating = courier && courierLessonStep === 'rating';
    const guidedCompletion = (courier ? courierLessonStep : customerHandoverStep) === 'complete';
    const guidedCustomerHandover = !courier && customerHandoverStep !== null && !guidedCompletion;
    const customerHint = ({
      refuse: 'Клиент хочет отказаться от кроссовок, отметь их на отказ, затем кликни на обозначения, отмеченные стрелками.',
      payment: 'Сверь с клиентом количество товара, и сумму к оплате. После готовности оплаты нажми Оплатить и выдать.',
    })[customerHandoverStep];
    const available = products.filter(p => ['issue', 'checked'].includes(states.get(p.shk)) || (courier && !states.has(p.shk)));
    const unpaid = available.filter(p => !isPrepaid(p));
    const eligible = products.filter(p => !['missing', 'defect'].includes(states.get(p.shk)));
    const amount = unpaid.reduce((sum, p) => sum + p.price, 0) + bags.reduce((sum, bag) => sum + bag.price, 0);
    const money = n => new Intl.NumberFormat('ru-RU').format(n) + ' ₽';
    const icon = (src, label) => '<img src="' + src + '" alt="' + label + '" title="' + label + '">';
    const badge = (cls, src, label) => '<span class="ho-badge ' + cls + '" tabindex="0" aria-label="' + label + '"><img src="' + src + '" alt=""><span class="ho-badge-tooltip" aria-hidden="true">' + label + '</span></span>';
    const button = (action, label, cls = '', disabled = false) => '<button type="button" class="' + cls + '" data-handover="' + action + '"' + (disabled ? ' disabled' : '') + '>' + label + '</button>';

    order.onclick = null;
    if (completed) {
      order.innerHTML = '<div class="ho-shell">' + issueRail() + '<div class="ho-summary"><h2>Итоги работы с заказом</h2><dl>' +
        (courier ? '<div><dt>ID курьера</dt><dd>' + customer.qr + '</dd></div><div><dt>Ячейка</dt><dd>' + customer.cell + '</dd></div>' : '<div><dt>Оплачено</dt><dd>' + money(completedAmount) + '</dd></div>') +
        '<div><dt>Выдано</dt><dd>' + products.filter(p => states.get(p.shk) === 'issued').length + '</dd></div>' +
        (courier ? '' : '<div><dt>Отменено</dt><dd>' + products.filter(p => ['refused', 'defect'].includes(states.get(p.shk))).length + '</dd></div>') +
        '<div><dt>' + (courier ? 'Не найдено' : 'Надо найти') + '</dt><dd>' + products.filter(p => states.get(p.shk) === 'missing').length + '</dd></div></dl>' +
        (!courier ? '<div class="ho-info ho-summary-note"><img src="info_circle.svg" alt=""><div>Не торопитесь сразу после выдачи сканировать отменённые товары в возвратную коробку. Клиент может передумать и забрать товар до его добавления в коробку.</div></div>' + button('returns', 'Перейти к возврату', 'ho-soft', guidedCompletion) : '') +
        (courier && !ratingDone ? '<h3>Оцените курьера</h3><div class="ho-rating">' + [1, 2, 3, 4, 5].map(n => button('rate:' + n, icon(n <= rating ? 'star-filled.svg' : 'star-empty.svg', n + ' из 5'))).join('') + '</div>' + (guidedRating ?
          '<div class="courier-review"><textarea aria-label="Комментарий к оценке" placeholder=" " required></textarea><div data-rating-hint></div></div>' :
          '<textarea aria-label="Комментарий к оценке"></textarea>') + '<div>' +
          button('skip-rating', 'Пропустить', 'ho-soft', guidedRating) + button('submit-rating', 'Отправить', 'ho-primary', !rating || (guidedRating && !courierReview.trim())) + '</div>' : button('next', 'Следующий клиент', 'ho-primary')) + '</div></div>';
    } else {
      const cards = products.map(p => {
        const status = states.get(p.shk);
        const refusing = ['refuse', 'missing', 'defect'].includes(status);
        const locked = (!status && !courier) || status === 'missing' || status === 'defect';
        const opened = handoverMenu === p.shk;
        return '<article class="ho-card ' + (refusing ? 'ho-refusing' : '') + (status === 'missing' ? ' ho-missing' : '') + '"><div class="ho-image ' + (opened ? 'ho-menu-open' : '') + '">' + issuePicture(p) +
          '<div class="ho-decisions">' + button('issue:' + p.shk, 'Выдать', refusing ? '' : 'ho-green', locked) +
          button('refuse:' + p.shk, 'Отменить', refusing ? 'ho-red' : '', courier || locked || isPrepaid(p)) + '</div>' +
          '<div class="ho-badges">' + badge(p.returnable ? 'ho-returnable' : 'ho-nonreturnable',
            p.returnable ? 'return-arrow.svg' : 'no-return.svg', p.returnable ? 'Возвратный товар' : 'Невозвратный товар') +
          (courier ? '' : badge(p.check ? 'ho-must-check' : 'ho-can-skip', 'customer-package-box.svg',
            p.check ? 'Проверьте товар перед примеркой' : 'Не требует проверки')) + '</div>' +
          (!courier ? '<span class="ho-unpaid ' + (isPrepaid(p) ? 'ho-paid' : '') + '">' + (isPrepaid(p) ? 'Оплачен' : 'Не оплачен') + '</span>' : '') + (refusing ? '<span class="ho-refusal">' + (status === 'defect' ? icon('defect.svg', '') + 'Брак' : 'Отказ') + '</span>' : '') +
          (status === 'missing' ? '<span class="ho-stamp"><span aria-hidden="true">НАДО НАЙТИ　</span>НАДО НАЙТИ<span aria-hidden="true">　НАДО НАЙТИ</span></span>' : '') +
          '<div class="ho-card-actions">' + (opened ? (status === 'missing' ? button('found:' + p.shk, 'Получилось найти', 'ho-found') : button('missing:' + p.shk, 'Не могу найти', 'ho-danger') + (status === 'refuse' ? button('defect:' + p.shk, 'Отметить брак', 'ho-danger') : '')) : '') +
          '<div>' + (courier ? '' : button('menu:' + p.shk, opened ? '×　Скрыть' : icon('vertical_dots.svg', '') + 'Действия с товаром', opened ? 'ho-hide' : 'ho-item-menu')) + button('detail:' + p.shk, icon('zoom.svg', 'Увеличить')) + '</div></div></div>' +
          '<div class="ho-data"><div class="ho-code"><strong><span>' + p.shk.slice(0, -4) + '</span> ' + p.shk.slice(-4) + '</strong>' + button('copy:' + p.shk, icon('copy.svg', 'Скопировать ШК'), 'ho-copy') + '</div>' +
          '<p>' + p.name + '</p><b class="ho-price">' + (customer.star || courier ? icon('wallet.svg', '') : '') + money(p.price) + '</b><p><label>Размер:</label> ' + handoverSizes[issueCatalog.indexOf(p)] + '　<label>Цвет:</label> ' + handoverColors[issueCatalog.indexOf(p)] +
          '</p><p><label>Баркод:</label> ' + (200000000000 + Number(p.shk)) + button('copy:' + (200000000000 + Number(p.shk)), icon('copy.svg', 'Скопировать баркод'), 'ho-copy') + '</p><p><label>Комплектация:</label> 1 шт.</p></div></article>';
      }).join('');
      const controls = '<div class="ho-controls">' +
        button('finish', courier ? 'Выдать' : available.length ? amount ? 'Оплатить и выдать' : 'Выдать' : 'Провести отмену', available.length ? 'ho-primary' : 'ho-outline') +
        button('pause', 'Снять с примерки', 'ho-outline') + '</div>';
      const needsCheck = products.some(p => p.check);
      order.innerHTML = '<div class="ho-shell ' + (courier ? 'ho-courier' : '') + '">' + issueRail() + '<div class="ho-main">' +
        (courier ? '<div class="ho-courier-header"><div>' + icon('courier-backpack.svg', '') + ' ID курьера<br><strong>' + customer.qr + '</strong></div>' + controls + '</div>' : '') +
        '<div class="ho-workspace"><div class="ho-order" role="complementary">' +
        (courier ? '' : '<div class="ho-client"><div>Клиент<br><strong>+7 (***) ••• ' + customer.phone.slice(0, 2) + ' ' + customer.phone.slice(2) + '</strong></div>' + (customer.star ? '<span>' + icon('vip.png', 'Клиент со звёздочкой') + '</span>' : '') + '</div>') +
        '<div class="ho-cell"><small>Ячейка</small><strong>' + customer.cell + '</strong></div>' +
        '<p>Товаров<strong>' + available.length + ' из ' + products.length + '</strong></p><p class="ho-packets">Пакетов<strong>' + bags.length + '</strong>' +
        (courier ? '' : button('bags', '+', 'ho-plus')) + '</p>' +
        (courier ? '<div class="ho-info"><b>Рекомендуемое количество пакетов для выдачи:</b><br>Средний пакет: 1</div>' :
          '<p>К оплате<strong class="' + (customer.star ? 'ho-wallet' : '') + '">' + (customer.star ? icon('wallet.svg', '') : '') + money(amount) + '</strong>' + button('payment', 'Детали оплаты ›', 'ho-link') + (customer.star ? icon('wallet.svg', '') : '') + '</p>' + controls) + '</div>' +
        '<section class="ho-work">' + (!courier && !bannerHidden ? '<div class="ho-info ' + (needsCheck ? 'ho-warm' : '') + '">' + icon(needsCheck ? 'notification_bell.svg' : 'info_circle.svg', '') + button('dismiss', '×') + '<div><b>Особые условия проверки товаров</b><br>' + (needsCheck ? 'Не все товары из этого заказа надо проверять до примерки' : 'Товары в этом заказе не надо проверять до примерки') + '</div></div>' : '') +
        (!courier ? '<div class="ho-bulk">' + button('all-issue', 'Выдать все', eligible.every(p => available.includes(p)) && eligible.length ? 'ho-soft' : '', !eligible.length) + button('all-refuse', 'Отменить все', eligible.length && eligible.filter(p => !isPrepaid(p)).every(p => states.get(p.shk) === 'refuse') ? 'ho-soft' : '', !eligible.some(p => !isPrepaid(p))) + (customerHint ? '<p class="customer-handover-hint" aria-label="' + customerHint + '"></p>' : '') + '</div>' : '') +
        '<div class="ho-grid">' + cards + (guidedHandover ?
          '<p class="courier-handover-hint" aria-label="Сложи все товары в пакет и отдай его курьеру. Не забудь провести выдачу, иначе курьер не сможет закрыть заказ!"></p>' :
          '') + '</div></section></div></div></div>';
    }

    if (guidedHandover || guidedRating || guidedCompletion || guidedCustomerHandover) {
      nav.inert = true;
      home.querySelector(':scope > aside').inert = true;
      document.querySelector('#virtual-scanner').inert = true;
      if (!guidedCustomerHandover) {
        for (const element of order.querySelectorAll('.ho-clients,.ho-order,.ho-card,[data-handover="pause"]')) {
          element.inert = true;
        }
      }
    }
    if (guidedCustomerHandover) restrictCustomerHandover();
    if (guidedHandover) {
      typeLessonText(order.querySelector('.courier-handover-hint'), () => {});
      order.querySelector('.ho-courier-header [data-handover="finish"]').focus();
    }

    if (guidedCompletion) {
      order.querySelector('.ho-summary [data-handover="next"]').focus();
    }
    if (guidedRating) {
      const field = order.querySelector('textarea');
      const hintSlot = order.querySelector('[data-rating-hint]');
      if (!courierRatingHint) {
        courierRatingHint = document.createElement('p');
        courierRatingHint.setAttribute('aria-label', 'Обязательно поставь курьеру оценку и напиши краткий отзыв в этом окне');
        hintSlot.append(courierRatingHint);
        typeLessonText(courierRatingHint, () => {});
      } else {
        hintSlot.append(courierRatingHint);
      }
      field.value = courierReview;
      field.addEventListener('input', () => {
        courierReview = field.value;
        order.querySelector('[data-handover="submit-rating"]').disabled = !rating || !courierReview.trim();
      });
    }

    const modal = (title, body, confirm, action) => {
      const dialog = document.createElement('dialog');
      dialog.className = 'ho-modal';
      dialog.innerHTML = '<button class="ho-close" aria-label="Закрыть">×</button><h2>' + title + '</h2>' + body +
        (confirm ? '<footer><button class="ho-soft">Отменить</button><button class="ho-primary">' + confirm + '</button></footer>' : '');
      dialog.querySelector('.ho-close').onclick = () => dialog.close();
      if (confirm) {
        const cancel = dialog.querySelector('footer .ho-soft');
        if (confirm === 'Да, найду его позже') {
          cancel.textContent = 'Не надо';
          dialog.classList.add('ho-missing-dialog');
        }
        cancel.onclick = () => dialog.close();
        dialog.querySelector('footer .ho-primary').onclick = () => { dialog.close(); action(); };
      }
      dialog.addEventListener('close', () => dialog.remove(), {once: true});
      document.body.append(dialog);
      dialog.showModal();
      return dialog;
    };

    order.onkeydown = guidedCustomerHandover ? event => {
      const target = event.target.closest('[data-handover^="explain:"]');
      if (target && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        target.click();
      }
    } : null;
    order.onclick = event => {
      const target = event.target.closest('[data-handover]');
      if (!target || target.inert) return;
      const [action, id] = target.dataset.handover.split(':');
      if (guidedCustomerHandover && action === 'explain' && customerHandoverStep === 'badges') {
        showCustomerBadgeHelp(id, target);
        return;
      }
      if (guidedHandover && action !== 'finish') return;
      if (guidedRating && action !== 'rate' && action !== 'submit-rating') return;
      if (guidedCompletion) {
        if (action === 'next' && target.closest('.ho-summary')) { Promise.resolve(window.wbLearning?.(window.wbActiveLesson,true)).finally(()=>location.reload()); }
        return;
      }
      const p = products.find(product => product.shk === id);
      switch (action) {
        case 'order': identify(id); return;
        case 'dismiss': bannerHidden = true; break;
        case 'menu': handoverMenu = handoverMenu === id ? '' : id; break;
        case 'copy': navigator.clipboard?.writeText(id).catch(() => {}); return;
        case 'refuse':
          if (courier || isPrepaid(p)) return;
          if (guidedCustomerHandover) customerHandoverStep = 'badges';
          states.set(id, action);
          break;
        case 'issue':
          states.set(id, action);
          break;
        case 'all-issue':
        case 'all-refuse':
          for (const product of products) {
            if (action === 'all-refuse' && isPrepaid(product)) continue;
            if (['checked', 'issue', 'refuse'].includes(states.get(product.shk))) states.set(product.shk, action.slice(4));
          }
          break;
        case 'found': states.set(id, 'refuse'); handoverMenu = ''; break;
        case 'missing':
          modal('Отметить товар как утерянный?', '<p>У вас будет 48 часов на поиск. Клиента можно отпустить.</p><p>Если найдёте товар, отсканируйте его в разделе «Приёмка». Мы отправим уведомление покупателю о том, что его можно забрать.</p><details><summary>Как быть, если у товара истекает срок хранения</summary><p>Если осталось меньше 2 дней, отметьте товар как утерянный. Тогда срок продлится ещё на 48 часов.</p></details>', 'Да, найду его позже', () => {states.set(id, 'missing'); renderOrder();});
          return;
        case 'defect':
          modal('Отметить товар ' + id + ' как<br>бракованный?', '', 'Подтвердить', () => {
            states.set(id, 'defect');
            handoverMenu = '';
            renderOrder();
          }).classList.add('ho-defect-dialog');
          return;
        case 'detail': showIssueDetail(p); return;
        case 'payment':
          modal('Детали оплаты', '<dl class="ho-payment"><div><dt>WB кошелёк</dt><dd>' + (customer.star ? money(amount) : '0 ₽') + '</dd></div><div><dt>Другие способы</dt><dd>' + (customer.star ? '0 ₽' : money(amount)) + '</dd></div><div><dt>Итого</dt><dd>' + money(amount) + '</dd></div></dl>').classList.add('ho-payment-dialog');
          return;
        case 'bags': {
          const options = [{name:'Пакет-майка', image:'small_bag.png', price: 5}, {name:'Средний', image:'medium_bag.png', price: 9}, {name:'Большой пакет', image:'big_bag.png', price: 15}];
          const dialog = modal('Добавить пакет', options.map(bag => '<div class="ho-bag">' + icon(bag.image, '') + '<div>' + bag.name + '<div><button class="ho-primary">' + money(bag.price) + ' +</button></div></div></div>').join(''));
          dialog.classList.add('ho-bag-drawer');
          dialog.querySelectorAll('.ho-bag button').forEach((btn, i) => { btn.onclick = () => { bags.push(options[i]); renderOrder(); }; });
          return;
        }
        case 'finish':
          if (guidedHandover) courierLessonStep = 'rating';
          if (guidedCustomerHandover) customerHandoverStep = 'complete';
          issue.querySelector('[role=status]').classList.remove('ho-order-notice');
          for (const product of products) {
            const status = states.get(product.shk);
            if (status === 'checked' || status === 'issue' || (courier && !status)) {
              states.set(product.shk, 'issued');
              if (!courier) issuedStates.set(product.shk, 'issued');
            }
            if (status === 'refuse') states.set(product.shk, 'refused');
          }
          completedAmount = courier ? 0 : amount;
          completed = true;
          completedClients.add(customer);
          queuedClients.delete(customer);
          if (available.length) trainingAudio.play('woman/thanks_for_order_rate_pickpoint', {setting: 'phrase-0'});
          break;
        case 'returns': nav.querySelector('[aria-label="Возврат"]').click(); return;
        case 'pause':
        case 'next':
          identified = false;
          open(activeTab);
          return;
        case 'rate': {
          const comment = order.querySelector('textarea').value;
          rating = Number(id);
          renderOrder();
          order.querySelector('textarea').value = comment;
          order.querySelectorAll('.ho-rating button')[rating - 1].focus();
          return;
        }
        case 'submit-rating':
          if (guidedRating) {
            if (!rating || !courierReview.trim()) return;
            courierLessonStep = 'complete';
          }
          ratingDone = true;
          break;
        case 'skip-rating': ratingDone = true; break;
      }
      renderOrder();
    };
  }

  function identify(code) {
    const match = clientForCode(code);
    if (!match) {
      message(landing, 'Учебный заказ не найден. Выберите код в учебном сканере.');
      return;
    }
    if (completedClients.has(match)) {
      if (identified) issue.querySelector('[role=status]').classList.add('ho-order-notice');
      message(identified ? issue : landing, 'Заказ уже обработан.');
      return;
    }
    if (identified && match === customer) return;
    sessions.set(customer.phone, {states, bags, scanned: scannedOrder.slice()});
    queuedClients.add(match);
    customer = match;
    products = match.items.map(i => issueCatalog[i]);
    const session = sessions.get(match.phone);
    states = session?.states ?? new Map();
    bags = session?.bags ?? [];
    scannedOrder.splice(0, scannedOrder.length, ...(session?.scanned ?? []));
    completed = ratingDone = false;
    completedAmount = rating = 0;
    scanNotice = '';
    scanError = false;
    special = true;
    unpaidOnly = false;
    handoverMenu = '';
    bannerHidden = false;
    identified = true;
    message(landing, '');
    issue.querySelector('[role=status]').classList.remove('ho-order-notice');
    message(issue, '');
    lookup.reset();
    nav.querySelectorAll('.tab').forEach(tab => tab.classList.toggle('active', tab.getAttribute('aria-label') === 'Выдача'));
    open('Выдача');
    renderOrder();
    trainingAudio.playCell(customer.cell, {setting: 'phrase-9'});
  }

  function checkReturn(code) {
    candidate = undefined;
    accept.hidden = true;
    const product = issueCatalog.find(({shk}) => shk === code);
    const state = issuedStates.get(code);
    if (!product) return message(returns, 'Товар не найден в учебном заказе.');
    if (state === 'returned') return message(returns, 'Возврат этого товара уже принят.');
    if (state !== 'issued') return message(returns, 'Товар не был выдан клиенту.');
    if (!product.returnable) return message(returns, 'Товар невозвратный.');

    candidate = product;
    message(returns, product.name + ' · можно принять возврат.');
    accept.hidden = false;
  }

  lookup.onsubmit = event => {
    event.preventDefault();
    identify(event.currentTarget.elements.phone.value.trim());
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
    if (!candidate || issuedStates.get(candidate.shk) !== 'issued') return;
    issuedStates.set(candidate.shk, 'returned');
    const row = document.createElement('li');
    row.textContent = `${candidate.name} · ${candidate.shk} · Возврат принят`;
    returns.querySelector('ol').append(row);
    trainingAudio.play('woman/return_accepted', {setting: 'phrase-2-3'});
    checkReturn(candidate.shk);
    renderOrder();
  };


  // Return workspace uses only synthetic training inventory.
  const workspace=document.createElement('section');
  workspace.className='customer-training return-workspace';
  workspace.hidden=true;
  home.append(workspace);
  const catalog=issueCatalog.map(({name,shk},i)=>({name,shk,cell:[156,0,17,82,305,1,24,51,12][i],kind:i%3===0?'Для брака':'Для МП-товаров',extra:i===3,status:["С отметкой брака","Автоотмены","Возврат из дома","Излишки","Вернуть продавцу (DBS)","Списанные товары","Излишки на проверке","Надо найти","Ожидают отмены"][i]}));
  const boxes=['Все товары','Для брака','Для МП-товаров'].map((kind,i)=>({id:String(1000+i),kind,items:[],created:new Date(Date.now()-7200000),closed:new Date(Date.now()-3600000)}));
  const seedProducts=catalog.slice();
  for(let n=0;n<3;n++){
    const items=Array.from({length:[3,4,2][n]},(_,i)=>{
      const product={...seedProducts[(n*3+i)%seedProducts.length],shk:String(91000000000+n*100+i),kind:'Все товары'};
      catalog.push(product);
      return product.shk;
    });
    boxes.push({id:String(5449640497-n),kind:'Все товары',items,created:new Date(Date.now()-(n+2)*3600000),closed:new Date(Date.now()-(n+1)*3600000)});
  }
  // Preserve sample contents in a closed historical return box.
  const initialOpenBox=boxes.find(b=>b.kind==='Все товары');
  for(let i=0;i<5;i++){
    const product={...seedProducts[i],shk:String(92000000000+i)};
    catalog.push(product);
    initialOpenBox.items.push(product.shk);
  }
  let boxNoticeDismissed=false; let warningDismissed=false; let mode='Товары',category='Все товары',filter='Все товары',sort='От новых к старым',hideExtra=false,selected=null;
  const sidebar=document.createElement('div');sidebar.className='return-sidebar';sidebar.hidden=true;
  home.querySelector('aside').append(sidebar);
  const glyphs=['accept.svg','box-delivery.svg','mp_box.svg','cardboard.svg','trash.svg'];
  const modes=['Товары','Коробки','WB MP','Картон','Утиль'];
  sidebar.innerHTML=modes.map((x,i)=>'<button type="button" data-mode="'+x+'"><span class="rw-side-icon"><img src="'+glyphs[i]+'" alt="">'+(i===0?'<span class="rw-side-count"></span>':'')+'</span><span>'+x+'</span></button>').join('');
  const pending=()=>catalog.filter(p=>!boxes.some(b=>b.items.includes(p.shk)));
  const date=d=>d.toLocaleString('ru-RU',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
  const badge=document.createElement('b');badge.className='nav-badge';nav.querySelector('[aria-label="Возврат"] .nav-icon').append(badge);
  const picture=p=>'<svg viewBox="0 0 220 180" aria-hidden="true"><rect width="220" height="180" rx="8" fill="#eef0f3"/><g fill="#c6bfd1" stroke="#82768e" stroke-width="2">'+(p.name==='Чайник'?'<path d="M75 65h70l12 85H63zM145 75q65 0 35 55h-25M75 80 38 60l20 55"/>' : p.name==='Кроссовки'?'<path d="M30 110q40 0 65-45l30 28 65 24v28H30z"/>' : '<path d="M78 40 45 60 22 110l35 18 18-34v62h70V94l18 34 35-18-23-50-33-20q-32 30-64 0z"/>')+'</g></svg>';
  function cards(items,openBox=null){return '<div class="rw-grid">'+items.map(p=>'<div class="rw-card '+(mode==='Товары'?'':'packed')+'"><div class="rw-cell"><small>Ячейка</small><strong>'+p.cell+'</strong></div>'+picture(p)+(openBox&&!openBox.closed?'<button class="rw-unpack" data-unpack="'+p.shk+'" aria-label="Переместить товар в другую коробку"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5m6-6-6 6 6 6"/></svg><span class="rw-unpack-tip">Переместить<br>товар в другую<br>коробку</span></button>':'')+(mode==='Товары'?'<div class="rw-actions"><button data-action="'+p.shk+'"><svg class="rw-dots" viewBox="0 0 16 24" fill="currentColor" aria-hidden="true"><circle cx="8" cy="5" r="1.6"/><circle cx="8" cy="12" r="1.6"/><circle cx="8" cy="19" r="1.6"/></svg><span>Действия с товаром</span></button><button data-zoom="'+p.shk+'" aria-label="Увеличить"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6M6 10h8m-4-4v8"/></svg></button></div>':'')+'<div class="rw-product-info"><button type="button" data-copy="'+p.shk+'" >'+p.shk.slice(0,-4)+' <strong>'+p.shk.slice(-4)+'</strong> <span class="rw-copy-icon"><img src="copy.svg" alt="Копировать"><span class="rw-copy-tip">Копировать штрихкод</span></span></button><b class="rw-product-name" tabindex="0"><span class="rw-name-text">'+p.name+'</span><span class="rw-name-tip">'+p.name+'</span></b><small>Баркод: '+(200000000000+Number(p.shk))+' <button data-copy="'+(200000000000+Number(p.shk))+'" aria-label="Скопировать баркод"><span class="rw-copy-icon"><img src="copy.svg" alt="Копировать"><span class="rw-copy-tip">Скопировать</span></span></button></small></div></div>').join('')+'</div>'}
  function rwDropdown(key,value,options){return '<div class="rw-dropdown"><button type="button" class="rw-dropdown-trigger" aria-expanded="false" data-dropdown="'+key+'">'+value+'<img src="chevron-down.svg" alt=""></button><div class="rw-dropdown-menu" hidden>'+options.map(x=>'<button type="button" data-choice="'+key+'" data-value="'+x+'" class="'+(x===value?'selected':'')+'">'+x+'</button>').join('')+'</div></div>'}
  function closeReturnMenus(){workspace.querySelectorAll('.rw-dropdown-menu').forEach(m=>{m.hidden=true;m.previousElementSibling.setAttribute('aria-expanded','false')})}
  document.addEventListener('click',e=>{if(!e.target.closest('.rw-dropdown'))closeReturnMenus()});
  document.addEventListener('keydown',e=>{if(e.key==='Escape')closeReturnMenus()});
  function showMpToast(){document.querySelector('.rw-mp-toast')?.remove();const n=document.createElement('div');n.className='rw-mp-toast';n.setAttribute('role','status');n.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M12 11v6M12 7h.01"/></svg><span>Вы в разделе приемки МП товаров. Выберите или создайте коробку TRBX и начните приемку.</span><button aria-label="Закрыть">×</button>';document.body.append(n);const timer=setTimeout(()=>n.remove(),4000);n.querySelector('button').onclick=()=>{clearTimeout(timer);n.remove()}}
  function showMpGuide(){if(document.querySelector('.rw-mp-guide'))return;const d=document.createElement('dialog');d.className='rw-changes-dialog rw-mp-guide';d.innerHTML='<button class="rw-changes-x" aria-label="Закрыть">×</button><h2>Приемка МП товаров</h2><ol><li>Перейдите на вкладку «Коробки», выберете тип коробки «Для МП-товаров»</li><li>Создайте коробку TRBX и переключитесь на неё.</li><li>Отсканируйте любой стикер WB-MP на коробке от поставщика.</li><li>Сканируйте товары в коробку, пока не закончится место.</li><li>Затем закройте коробку в программе и создайте следующую.</li></ol><div class="rw-mp-diagram"><aside><div>WB</div><div><img src="accept.svg">Товары</div><div class="active"><img src="box-delivery.svg">Коробки</div><div><img src="mp_box.svg">WB MP</div></aside><section><header>Выдача　　Приёмка　　<span>Возврат</span>　　Еще</header><nav>Все товары ⓘ　 <span>Для МП-товаров</span></nav><article><i>←</i><b>↑</b></article></section></div><button class="rw-mp-more">Что еще изменилось?　<span>›</span></button><ul class="rw-mp-extra" hidden><li>Одновременно может быть открыто не более 3 коробок.</li><li>Коробку для МП-товаров (TRBX) можно создать даже без физической наклейки.</li><li>Для начала приемки достаточно отсканировать один стикер WB-MP от поставщика.</li><li>Вы можете принимать несколько поставок одновременно — достаточно отсканировать один стикер WB-MP на коробке другого поставщика.</li><li>В одну коробку TRBX можно складывать товары от разных поставщиков.</li><li>В этот тип коробок нельзя добавлять обычные возвраты.</li></ul><button class="rw-changes-close">Перейти в МП-коробки</button>';document.body.append(d);d.querySelector('.rw-changes-x').onclick=()=>d.close();function go(){mode='Коробки';category='Для МП-товаров';selected=null;renderWorkspace()}d.querySelector('.rw-changes-close').onclick=()=>{d.close();go();showMpToast()};d.querySelector('.rw-mp-more').setAttribute('aria-expanded','false');d.querySelector('.rw-mp-more').onclick=()=>{const extra=d.querySelector('.rw-mp-extra'),more=d.querySelector('.rw-mp-more');extra.hidden=!extra.hidden;more.setAttribute('aria-expanded',String(!extra.hidden));more.querySelector('span').textContent=extra.hidden?'›':'⌄';if(!extra.hidden)d.scrollTop=d.scrollHeight;else d.scrollTop=0};d.onclose=()=>d.remove();d.showModal()}
  let cartonBoxes=[16,12,9].map((qty,i)=>({id:String(5449640453-i),qty,closed:new Date(Date.now()-(i+4)*86400000)})),cartonSelected=cartonBoxes[0].id,cartonAvailable=21;
  function renderCarton(){const box=cartonBoxes.find(x=>x.id===cartonSelected)||cartonBoxes[0];workspace.innerHTML='<div class="rw-boxes rw-carton-boxes"><button data-carton-create><span class="rw-create-plus">+</span><span>Создать</span></button>'+cartonBoxes.map(x=>'<button data-carton-id="'+x.id+'" class="closed '+(x.id===box.id?'chosen':'')+'">Коробка картона<br>'+x.id+' <span class="rw-box-copy" data-box-copy="'+x.id+'"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="7" y="7" width="14" height="14" rx="2"/><path d="M17 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h2"/></svg><span class="rw-box-copy-tip">Скопировать</span></span></button>').join('')+'</div><div class="rw-box-detail rw-carton-detail"><div class="rw-layout"><div class="rw-summary"><small>Коробка картона</small><h2>'+box.id+'</h2><button data-carton-label data-label aria-label="Скачать наклейку"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M12 3v12m-5-5 5 5 5-5M3 16v2a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3v-2"/></svg><span class="rw-label-tip">Скачать наклейку</span></button><p class="rw-box-date closed"><svg viewBox="0 0 24 24" fill="none" stroke="#d10c36" stroke-width="1.5"><path d="m3 6 9-5 9 5v12l-9 5-9-5V6Zm0 0 9 5 9-5M12 11v12M7.5 3.5l9 5v5"/></svg>'+date(box.closed)+'</p><div class="rw-count">Количество товаров<strong>'+box.qty+' из '+box.qty+'</strong></div></div><div><div class="rw-carton-card"><div class="rw-carton-picture"><svg viewBox="0 0 180 200"><path fill="#d5b3b0" d="M8 48 88 5 172 46 92 94Z"/><path fill="#b68e9e" d="M8 48 92 94 92 195 8 147Z"/><path fill="#78517e" d="M92 94 172 46 172 147 92 195Z"/><path fill="#a38ab7" d="M45 28 59 20 143 63 129 72 129 104 115 112 115 80Z"/><path stroke="#896977" fill="none" d="M8 48 92 94 172 46M88 5 92 94"/></svg></div><div class="rw-carton-caption"><strong>'+box.qty+' шт</strong><span>Картон</span></div></div></div></div></div>'}
  function createCarton(){const d=document.createElement('dialog');d.className='rw-changes-dialog rw-carton-dialog';d.innerHTML='<button class="rw-changes-x" aria-label="Закрыть">×</button><h2>Введите количество картона</h2><input type="number" min="1" max="'+cartonAvailable+'" step="1" placeholder="От 1 до '+cartonAvailable+'"><div class="rw-carton-buttons"><button class="rw-carton-back">Вернуться назад</button><button class="rw-changes-close" disabled>Создать</button></div>';document.body.append(d);const input=d.querySelector('input'),submit=d.querySelector('.rw-changes-close');const valid=()=>Number.isInteger(Number(input.value))&&Number(input.value)>=1&&Number(input.value)<=cartonAvailable;input.oninput=()=>submit.disabled=!valid();d.querySelector('.rw-changes-x').onclick=d.querySelector('.rw-carton-back').onclick=()=>d.close();submit.onclick=()=>{if(!valid())return;const qty=Number(input.value),id=String(Math.max(5449640500,...cartonBoxes.map(x=>Number(x.id)),...boxes.map(x=>Number(x.id)||0))+1);cartonBoxes.unshift({id,qty,closed:new Date()});cartonSelected=id;d.close();renderWorkspace()};d.onclose=()=>d.remove();d.showModal()}
  function showPackageWarning(){
    document.querySelector('.rw-package-warning')?.remove();
    const n=document.createElement('div');n.className='rw-mp-toast rw-package-warning';n.setAttribute('role','alert');
    n.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg><span>Выберите размер сейф-пакета</span><button type="button" aria-label="Закрыть">×</button>';
    Object.assign(n.style,{position:'fixed',bottom:'32px',left:'50%',transform:'translateX(-50%)',zIndex:'2147483647',display:'flex',alignItems:'center',gap:'16px',padding:'12px 18px',background:'#ff805c',color:'#fff',borderRadius:'8px',width:'max-content',maxWidth:'calc(100vw - 32px)',fontSize:'16px',lineHeight:'24px',visibility:'visible',opacity:'1',pointerEvents:'auto'});n.querySelector('svg').style.cssText='width:20px;height:20px;flex:none';n.querySelector('button').style.cssText='background:transparent;border:0;color:white;font-size:22px;cursor:pointer';(document.fullscreenElement||document.querySelector('#wb-home')||document.body).append(n);if(typeof n.showPopover==='function'){n.setAttribute('popover','manual');n.style.margin='0';n.style.top='auto';n.style.right='auto';n.style.border='0';try{n.showPopover()}catch(e){n.removeAttribute('popover')}}const timer=setTimeout(()=>n.remove(),3000);n.querySelector('button').onclick=()=>{clearTimeout(timer);n.remove()};
  }
  let preparation=null;
  function renderPreparation(){
    const p=preparation.product;
    sidebar.querySelectorAll('button').forEach(b=>b.disabled=true);
    workspace.innerHTML='<section class="rw-prep"><button data-prep-back>← Вернуться к открытой коробке</button><h2 style="text-align:left!important;align-self:stretch;justify-self:start;margin-left:0;margin-right:0">Товар необходимо подготовить к возврату</h2><div class="rw-prep-grid"><article class="rw-prep-product"><div class="rw-prep-photo">'+picture(p)+'<button data-zoom="'+p.shk+'" aria-label="Увеличить">⊕</button></div><div class="rw-prep-info"><strong>'+p.shk.slice(0,-4)+' <b>'+p.shk.slice(-4)+'</b></strong> <button data-copy="'+p.shk+'"><img src="copy.svg" alt="Копировать"></button><p>'+p.name+'</p><p>Размер: 0　Цвет:</p><p>Баркод: '+(200000000000+Number(p.shk))+' <button data-copy="'+(200000000000+Number(p.shk))+'"><img src="copy.svg" alt="Скопировать"></button></p><p>Комплектация: -</p></div></article><div class="rw-prep-steps"><section><h3><i>1</i>Отклейте старый стикер с товара и отложите его</h3></section><section><h3><i>2</i>Выберите размер сейф-пакета и поместите в него товар</h3><div class="rw-prep-options">'+['Малый','Средний','Большой','Пакет не нужен'].map(v=>'<label><input type="radio" name="rw-package" value="'+v+'" '+(preparation.size===v?'checked':'')+'>'+v+'</label>').join('')+'</div></section><section><h3><i>3</i>Наклейте новый стикер на упаковку и отсканируйте его.</h3><div class="rw-prep-qr"><img src="good_qr.svg" alt="Учебный QR-код"><span></span></div><p role="status"></p></section></div></div></section>';
  }
  function renderWorkspace(message=''){
    if(preparation){renderPreparation();return} sidebar.querySelectorAll('button').forEach(b=>b.disabled=false);
    badge.textContent=String(pending().length);const sideCount=sidebar.querySelector(".rw-side-count");if(sideCount){sideCount.textContent=pending().length;sideCount.hidden=!pending().length;}
    sidebar.querySelectorAll('button').forEach(b=>b.classList.toggle('active',b.dataset.mode===mode));
    if(mode==='Утиль'){workspace.innerHTML='<div class="rw-util-layout"><div class="rw-summary"><div class="rw-count">Количество товаров<strong>0</strong></div><button class="rw-primary" disabled>Утилизировать</button></div><div class="rw-util-empty"><img src="utilization.png" alt=""><span>Товаров к утилизации нет</span></div></div>';return} if(mode==='Картон'){renderCarton();return} if(mode==='Товары'){
      let items=pending().filter(p=>(filter==='Все товары'||p.status===filter)&&(!hideExtra||!p.extra));
      if(sort==='По возрастанию ячейки')items.sort((a,b)=>a.cell-b.cell);
      if(sort==='По убыванию ячейки')items.sort((a,b)=>b.cell-a.cell);
      if(sort==='От старых к новым')items.reverse();
      workspace.innerHTML='<div class="rw-layout"><div class="rw-summary"><div class="rw-count">Количество товаров<strong>'+pending().length+'</strong></div><button data-client class="rw-primary">Возврат от клиента</button><p class="rw-warning" '+(warningDismissed?'hidden':'')+'><button data-dismiss-warning aria-label="Закрыть">×</button>Добавьте товары из этого раздела в открытую возвратную коробку в течение 24 часов после присвоения им статуса отказа, автоотмены или приемки излишка. Для ПВЗ с переупаковкой срок возврата продлевается до 48 часов</p></div><div><div class="rw-toolbar">'+rwDropdown('filter',filter,["Все товары","С отметкой брака","Автоотмены","Возврат из дома","Излишки","Вернуть продавцу (DBS)","Списанные товары","Излишки на проверке","Надо найти","Ожидают отмены"])+rwDropdown('sort',sort,['По возрастанию ячейки','По убыванию ячейки','От новых к старым','От старых к новым'])+'<label><input type="checkbox" data-extra '+(hideExtra?'checked':'')+'> Скрыть излишки ('+pending().filter(p=>p.extra).length+')</label></div>'+cards(items)+'</div></div>';
     }else if(mode==='WB MP'){workspace.innerHTML='<div class="rw-boxes"><button class="rw-mp-how" data-mp-how><span>ⓘ</span>Как создать?</button></div><div class="rw-empty rw-mp-blank"></div>';
    }else if(mode==='Коробки'){
      const shown=boxes.filter(b=>b.kind===category);
      const box=shown.find(b=>b.id===selected);
      workspace.innerHTML='<div class="rw-tabs">'+['Все товары','Для брака','Для МП-товаров'].map(x=>'<button data-category="'+x+'" class="'+(category===x?'active':'')+'">'+x+(x==='Все товары'?'<span class="rw-category-help" tabindex="0" aria-label="Обычные возвратные коробки для переупакованных товаров и излишков"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M9.5 9a2.5 2.5 0 1 1 4.2 1.8c-1.2 1-1.7 1.4-1.7 3"/><path d="M12 17h.01"/></svg><span class="rw-category-tip">Обычные возвратные коробки<br>для переупакованных товаров и<br>излишков</span></span>':x==='Для МП-товаров'?'<span class="rw-category-help rw-mp-help" tabindex="0" aria-label="Остались товары для приемки"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M12 11v6M12 7h.01"/></svg><span class="rw-category-tip">Остались товары для приемки.<br>Если все товары приняты,<br>игнорируйте эту информацию</span></span>':'')+'</button>').join('')+'</div><div class="rw-boxes"><button data-new title="Создать коробку" class="'+(!selected?'home-chosen':'')+'">'+(category==='Все товары'?'<span class="rw-create-plus">+</span><span>Создать</span>':'<svg class="rw-home-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-label="Домой"><path d="M3 10.5 10.7 3.8a2 2 0 0 1 2.6 0L21 10.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 19.5z"/></svg>')+'</button>'+shown.map(b=>'<button data-box="'+b.id+'" class="'+(b.closed?'closed':'opened')+' '+(b.id===selected?'chosen':'')+'">Коробка<br>'+b.id+' <span class="rw-box-copy" data-box-copy="'+b.id+'" aria-label="Скопировать"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><rect x="7" y="7" width="14" height="14" rx="2"/><path d="M17 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h2"/></svg><span class="rw-box-copy-tip">Скопировать</span></span></button>').join('')+'</div>'+(box?'<div class="rw-box-detail">'+(category==='Все товары'&&!boxNoticeDismissed?'<div class="rw-box-notice">Если случайно добавили КГТ товар в возвратную коробку с другими товарами, то переместите в открытую пустую коробку не больше 2 раз<button data-dismiss-box-notice aria-label="Закрыть">×</button></div>':'')+'<div class="rw-layout"><div class="rw-summary"><small>Коробка</small><h2>'+box.id+'</h2><button data-label aria-label="Скачать наклейку"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M3 16v2a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3v-2"/></svg><span class="rw-label-tip">Скачать наклейку</span></button><p class="rw-box-date opened"><svg viewBox="0 0 24 24" fill="none" stroke="#15934c" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"><path d="m3 8 9 5 9-5M5 10v8l7 4 7-4v-8M12 13v9M3 8l-2-3 8-4 3 3 3-3 8 4-2 3-9-4-9 4Z M3 8l-2 4 8 4 3-3 3 3 8-4-2-4"/></svg>'+date(box.created)+'</p>'+(box.closed?'<p class="rw-box-date closed"><svg viewBox="0 0 24 24" fill="none" stroke="#d10c36" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"><path d="m3 6 9-5 9 5v12l-9 5-9-5V6Zm0 0 9 5 9-5M12 11v12M7.5 3.5l9 5v5"/></svg>'+date(box.closed)+'</p>':'')+'<div class="rw-count">Количество товаров<strong>'+box.items.length+(box.kind==='Все товары'?' из 60':'')+'</strong></div>'+(!box.closed?'<button data-close class="rw-primary" '+(!box.items.length?'disabled':'')+'>Закрыть коробку</button>':'')+'</div><div>'+(box.items.length?cards(catalog.filter(p=>box.items.includes(p.shk)),box):'<div class="rw-empty"><img src="scan_sticker.png" alt=""><p>Сканируйте только стикеры на товарах.<br>Упакуйте товары продавца в одну или несколько коробок TRBX</p></div>')+'</div></div></div>':'<div class="rw-empty rw-box-home">'+(category==='Для МП-товаров'?'<button type="button" class="rw-whats-new" data-whats-new><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="m2 9 10-5 10 5-10 5-10-5Zm4 2v6c4 4 8 4 12 0v-6"/></svg>Что изменилось</button>':'')+'<img src="'+(category==='Для МП-товаров'?'Скриншот-20261202-152041.png':'fbo_scan_box.png')+'" alt=""><p>Создайте коробку, чтобы принимать товары поставщиков.<br>Отсканируйте стикер формата TRBX или нажмите на кнопку «Нет наклейки».</p><button class="rw-primary" data-create>Нет наклейки</button></div>');
    }else workspace.innerHTML='<div class="rw-empty"><p>Учебный сценарий этого раздела пока не добавлен.</p></div>';
    const status=document.createElement('p');status.setAttribute('role','status');status.textContent=message;workspace.prepend(status);
  }

  let crStep=1,crProduct=null,crNotice='',crAdded=0;
  const crDone=new Set();
  const cr=document.createElement('div');cr.className='cr-flow';returns.append(cr);
  returns.classList.add('cr-return');
  function crStart(){workspace.hidden=true;returns.hidden=false;crStep=1;crProduct=null;crNotice='';crAdded=0;crRender()}
  function crScan(code){
    if(crStep===1){if(code!==customer.qr){crNotice='QR-код клиента не найден';crRender();return}crStep=2;crNotice='';crRender();return}
    if(crStep!==2)return;
    const p=products.find(p=>p.shk===code||String(200000000000+Number(p.shk))===code);
    if(!p||crDone.has(p.shk)||states.get(p.shk)==='returned'){crNotice='Товар не найден или уже возвращён';crRender();return}
    crProduct=p;crStep=3;crNotice='';crRender();
  }
  function crAllowed(){return !!crProduct&&!crDone.has(crProduct.shk)&&issuedStates.get(crProduct.shk)!=='returned'}
  function crRender(){
    const p=crProduct,allowed=crAllowed();
    const qr='<div class="rw-prep-qr"><img src="good_qr.svg" alt="Учебный QR"><span></span></div>';
    cr.innerHTML='<button data-cr="list" class="cr-back">← Вернуться к списку возвратов</button><main><div class="cr-steps">'+[1,2,3].map(n=>'<i class="'+(n<crStep?'done':n===crStep?'current':'')+'">'+(n<crStep?'✓':n)+'</i>').join('')+'</div><h2>'+(crStep===1?'Отсканируйте QR из клиентского приложения':crStep===2?(crAdded?'Отсканируйте следующий товар':'Отсканируйте товар'):'Проверьте и добавьте товар к списку возвратов')+'</h2>'+
    (crNotice?'<div class="cr-info '+(crNotice.startsWith('Товар добавлен')?'ok':'bad')+'">'+crNotice+'</div>':'')+
    (crStep===1?'<div class="cr-info">ⓘ　Отсканируйте QR-код из "Доставок" или из раздела "Возврат товара" в клиентском приложении</div><div class="cr-phone"><div>Wildberries</div><section>QR-код для доставок<img src="good_qr.svg"><small>Покажите код сотруднику пункта выдачи</small><b>Закрыть</b></section></div>':crStep===2?(!crAdded?'<div class="cr-info">ⓘ　Отсканируйте стикер на упаковке либо QR-код товара из клиентского приложения.</div>':'')+qr+'<button class="cr-soft" data-cr="manual">На товаре нет штрихкода</button>':'<div class="cr-info"><b>ⓘ　Особые условия проверки товаров</b><p>При возврате проверить только на подмену</p></div><div class="cr-info '+(allowed?'ok':'bad')+'"><b>Статус товара '+p.shk+'</b><p>'+(allowed?'Товар можно вернуть':'Товар уже добавлен к списку возвратов')+'</p></div><article class="cr-card"><div>'+picture(p)+'<button data-cr="detail" aria-label="Увеличить">⊕</button></div><section><strong>'+p.shk.slice(0,-4)+' <b>'+p.shk.slice(-4)+'</b></strong> <button data-cr="copy">▢</button><p>'+p.name+'</p><p>Размер: 0</p><p>Баркод: '+(200000000000+Number(p.shk))+'</p></section></article>')+'</main>'+(crStep===3?'<footer><button class="cr-soft" data-cr="cancel">Отменить</button><button class="cr-primary" data-cr="add" '+(allowed?'':'disabled')+'>Добавить товар</button></footer>':'');
  }
  cr.onclick=e=>{const b=e.target.closest('[data-cr]');if(!b)return;switch(b.dataset.cr){
    case 'list':showWorkspace();break;
    case 'cancel':crStep=2;crProduct=null;crNotice='';crRender();break;
    case 'manual':{const d=document.createElement('dialog');d.innerHTML='<form method="dialog"><h2>На товаре нет штрихкода</h2><input name="code" placeholder="Введите учебный штрихкод или баркод" required><button value="ok">Найти товар</button><button value="cancel" formnovalidate>Отменить</button></form>';document.body.append(d);d.onclose=()=>{if(d.returnValue==='ok')crScan(d.querySelector('input').value.trim());d.remove()};d.showModal();break}
    case 'copy':navigator.clipboard?.writeText(crProduct.shk);break;
    case 'detail':{const p=crProduct,d=document.createElement('dialog');d.className='it-detail';d.innerHTML='<button data-close>×</button><div class="it-detail-photo">'+picture(p)+'<span class="it-detail-return">↶</span><span class="it-detail-count">1/1</span></div><section><div class="it-detail-body"><p><label>Последнее изменение:</label> '+new Date().toLocaleString('ru-RU')+'</p><p><label>Ячейка:</label> '+customer.cell+'　<label>Штрихкод:</label> '+p.shk+'</p><h2>'+p.name+'</h2><p>Размер: 0</p><p>Баркод: '+(200000000000+Number(p.shk))+'</p><p>Комплектация: -</p></div></section>';document.body.append(d);d.querySelector('button').onclick=()=>d.close();d.onclose=()=>d.remove();d.showModal();break}
    case 'add':if(!crAllowed())return;states.set(crProduct.shk,'returned');crDone.add(crProduct.shk);{const existing=catalog.find(p=>p.shk===crProduct.shk);if(existing){existing.status='Возврат из дома';existing.kind='Все товары';for(const box of boxes)box.items=box.items.filter(x=>x!==existing.shk)}else catalog.push({...crProduct,cell:customer.cell,status:'Возврат из дома',kind:'Все товары'})}crAdded++;badge.textContent=String(pending().length);sidebar.querySelector('.rw-side-count').textContent=String(pending().length);crStep=2;crProduct=null;crNotice='Товар добавлен к списку возвратов. Отсканируйте следующий товар или вернитесь к списку возвратов';crRender();trainingAudio.play('woman/return_accepted',{setting:'phrase-2-3'});break;
  }};
  const crStyle=document.createElement('style');crStyle.textContent=`
#wb-home .cr-return{width:100%;max-width:none;box-sizing:border-box;padding:0;background:white;text-align:left;border-radius:12px;min-height:calc(100vh - 90px)}
#wb-home .cr-return>:not(.cr-flow){display:none!important}
#wb-home .cr-flow{position:relative;min-height:calc(100vh - 90px);display:flex;flex-direction:column;padding:24px 28px 0;box-sizing:border-box;color:#222}
#wb-home .cr-back{align-self:flex-start;border:0;background:none;color:#222;font:inherit;cursor:pointer}
#wb-home .cr-flow main{width:min(630px,100%);margin:36px auto 24px;text-align:center;flex:1}
.cr-steps{display:flex;justify-content:center;gap:25px;margin-bottom:20px}.cr-steps i{position:relative;width:40px;height:40px;border-radius:50%;display:grid;place-items:center;background:#efdafa;color:#c58af1;font-style:normal;font-weight:600;box-sizing:border-box}.cr-steps i:not(:last-child):after{content:'';position:absolute;left:100%;width:25px;height:2px;background:#d9b4f7}.cr-steps .current{border:2px solid #a832ff;color:#a832ff}.cr-steps .done{background:#a832ff;color:white}
#wb-home .cr-flow h2{font-size:24px;line-height:30px;margin:0 0 16px;font-weight:600}.cr-info{background:#dfeafa;border:1px solid #3986dd;border-radius:16px;padding:13px 18px;text-align:left;font-size:17px;line-height:26px;margin:8px 0}.cr-info p{margin:4px 0 0}.cr-info.ok{background:#eaffef;border-color:#159657}.cr-info.bad{background:#ffe9ed;border-color:#c90032}.cr-phone{width:170px;height:350px;border:6px solid #222;border-radius:30px;background:#371052;margin:16px auto;box-sizing:border-box;padding:20px 8px;color:white}.cr-phone section{background:white;color:#222;margin-top:55px;padding:12px 6px;border-radius:5px;font-size:12px}.cr-phone img{width:80px;display:block;margin:10px auto}.cr-phone b{display:block;background:#a832ff;color:white;margin-top:10px;padding:5px}.cr-phone small{display:block}
#wb-home .cr-flow .rw-prep-qr{width:225px;height:240px;margin:24px auto 40px}.cr-flow .rw-prep-qr img{width:160px;height:160px;filter:brightness(0)}
#wb-home .cr-flow button.cr-soft,#wb-home .cr-flow button.cr-primary{border:0;border-radius:24px;padding:14px 28px;font:inherit;font-weight:600;cursor:pointer;background:#efdafa;color:#a832ff}#wb-home .cr-flow button.cr-primary{background:#a832ff;color:white}#wb-home .cr-flow button:disabled{opacity:.45;cursor:default}
.cr-card{display:grid;grid-template-columns:26% 1fr;gap:24px;text-align:left;border-radius:12px;box-shadow:0 4px 20px #0001;overflow:hidden;margin-top:16px}.cr-card>div{position:relative;background:#eef0f3;aspect-ratio:3/4;display:grid;place-items:center}.cr-card svg{width:100%}.cr-card>div button{position:absolute;bottom:12px;right:12px;border:0;border-radius:50%;background:white;font-size:24px}.cr-card section{padding:16px 8px}.cr-card strong{font-size:24px;color:#777}.cr-card strong b{color:#222}.cr-card p{margin:8px 0}.cr-card section button{border:0;background:none}.cr-flow footer{display:flex;justify-content:center;gap:16px;padding:12px 0 20px;border-top:1px solid #f5f5f5}.cr-flow footer button{width:min(292px,45%)}
`;document.head.append(crStyle);

  function showWorkspace(){returns.hidden=true;workspace.hidden=false;sidebar.hidden=false;renderWorkspace()}
  sidebar.onclick=e=>{const b=e.target.closest('[data-mode]');if(!b)return;mode=b.dataset.mode;showWorkspace();if(mode==='WB MP')showMpGuide()};
  workspace.onchange=e=>{if(e.target.name==='rw-package'&&preparation){preparation.size=e.target.value;return}if(e.target.matches('[data-filter]'))filter=e.target.value;if(e.target.matches('[data-sort]'))sort=e.target.value;if(e.target.matches('[data-extra]'))hideExtra=e.target.checked;renderWorkspace()};
  workspace.onclick=e=>{if(e.target.closest('[data-prep-back]')){preparation=null;renderWorkspace();return}const trigger=e.target.closest('[data-dropdown]');if(trigger){const menu=trigger.nextElementSibling,open=menu.hidden;closeReturnMenus();menu.hidden=!open;trigger.setAttribute('aria-expanded',String(open));return}const choice=e.target.closest('[data-choice]');if(choice){if(choice.dataset.choice==='filter')filter=choice.dataset.value;else sort=choice.dataset.value;renderWorkspace();return}const copy=e.target.closest('[data-box-copy]');if(copy){navigator.clipboard?.writeText(copy.dataset.boxCopy).catch(()=>{});return}const b=e.target.closest('button');if(!b)return;
    if(mode==='Картон'){if(b.hasAttribute('data-carton-create')&&cartonAvailable>0)createCarton();if(b.dataset.cartonId){cartonSelected=b.dataset.cartonId;renderWorkspace()}if(b.hasAttribute('data-carton-label')){const a=document.createElement('a');const u=URL.createObjectURL(new Blob(['Учебная коробка картона '+cartonSelected],{type:'text/plain'}));a.href=u;a.download='training-carton-'+cartonSelected+'.txt';a.click();URL.revokeObjectURL(u)}return}
    if(b.hasAttribute('data-dismiss-warning')){warningDismissed=true;b.closest('.rw-warning').hidden=true;return} if(b.hasAttribute('data-client')){crStart();return}
    if(b.dataset.zoom||b.dataset.action){const p=catalog.find(x=>x.shk===(b.dataset.zoom||b.dataset.action));const d=document.createElement('dialog');d.innerHTML='<h2>'+p.name+'</h2>'+(b.dataset.zoom?picture(p):'<p>ШК: '+p.shk+'</p><p>'+p.status+'</p>')+'<button>Закрыть</button>';d.querySelector('button').onclick=()=>d.close();d.onclose=()=>d.remove();document.body.append(d);d.showModal();return}if(b.dataset.category){category=b.dataset.category;selected=null}
    if(b.dataset.box)selected=b.dataset.box;
    if(b.hasAttribute('data-new')){selected=null;renderWorkspace('Отсканируйте наклейку TRBX для создания коробки');return}
    if(b.hasAttribute("data-mp-how")){showMpGuide();return} if(b.hasAttribute("data-whats-new")){const d=document.createElement('dialog');d.className='rw-changes-dialog';d.innerHTML='<button class="rw-changes-x" aria-label="Закрыть">×</button><h2>Что изменилось</h2><h3>Появился новый тип коробки — Для МП-товаров</h3><p>Это обычная возвратная коробка со стикером TRBX — теперь товары поставщика нужно сканировать туда</p><h3>Основные моменты</h3><ul><li>Складывайте МП-товары отдельно от возвратов</li><li>В одну коробку можно добавлять товары от разных поставщиков</li><li>Для начала приёмки нужно отсканировать стикер WB-MP</li><li>Можно принимать несколько поставок одновременно — достаточно отсканировать стикер WB-MP на коробке другого поставщика</li></ul><button class="rw-changes-close">Закрыть</button>';document.body.append(d);d.querySelectorAll('button').forEach(x=>x.onclick=()=>d.close());d.addEventListener('close',()=>{d.remove();b.focus()},{once:true});d.showModal();return}
    if(b.hasAttribute("data-create")){renderWorkspace('Отсканируйте наклейку TRBX для создания коробки');return} const box=boxes.find(x=>x.id===selected);
    if(b.hasAttribute('data-dismiss-box-notice')){boxNoticeDismissed=true;renderWorkspace();return}if(b.dataset.unpack&&box&&!box.closed){box.items=box.items.filter(x=>x!==b.dataset.unpack);renderWorkspace();return}if(b.hasAttribute('data-close')&&box&&!box.closed&&box.items.length){const d=document.createElement('dialog');d.className='rw-close-box-dialog';d.innerHTML='<button class="rw-close-box-x" aria-label="Закрыть">×</button><h2>Вы уверены, что хотите закрыть коробку?</h2><p>Запакуйте коробку, наклейте возвратную этикетку и нажмите кнопку «Подтвердить»</p><div class="rw-close-box-actions"><button data-cancel>Отменить</button><button data-confirm>Подтвердить</button></div>';document.body.append(d);d.querySelector('[data-cancel]').onclick=d.querySelector('.rw-close-box-x').onclick=()=>d.close();d.querySelector('[data-confirm]').onclick=()=>{if(!box.closed&&box.items.length){box.closed=new Date();selected=box.id;trainingAudio.play('success_sound');renderWorkspace()}d.close()};d.addEventListener('close',()=>d.remove(),{once:true});d.showModal();return}
    if(b.dataset.copy){navigator.clipboard?.writeText(b.dataset.copy).catch(()=>{});renderWorkspace('Номер: '+b.dataset.copy);return}
    if(b.hasAttribute('data-label')&&box){const blob=new Blob(['Учебная коробка '+box.id],{type:'text/plain'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='training-box-'+box.id+'.txt';a.click();URL.revokeObjectURL(url)}
    renderWorkspace();
  };
  function createBox(code){if(!/^TRBX\d+$/i.test(String(code)))return;const kind=category;let id=String(code).replace(/^TRBX/i,'');if(boxes.some(b=>b.id===id))return;boxes.push({id,kind,items:[],created:new Date(),closed:null});selected=id;mode="Коробки";renderWorkspace()} function scanWorkspace(code){
    if(preparation){const q=preparation;if(!q.size||!/^\d{11}$/.test(code)||catalog.some(p=>p.shk===code)){if(!q.size){showPackageWarning()}else{workspace.querySelector('[role=status]').textContent='Отсканируйте новый учебный стикер';}trainingAudio.play('error_sound');return}if(q.box.closed||!pending().includes(q.product)){preparation=null;renderWorkspace('Товар уже собран или коробка закрыта');return}q.product.returnSticker=code;q.product.packageSize=q.size;q.box.items.push(q.product.shk);preparation=null;renderWorkspace('Товар добавлен в коробку');trainingAudio.play('success_sound');return}

    const scannedBox=boxes.find(b=>b.id===String(code).replace(/^TRBX/i,''));if(scannedBox){mode='Коробки';category=scannedBox.kind;selected=scannedBox.id;renderWorkspace();return}
    const box=boxes.find(b=>b.id===selected);
    if(mode==="Коробки"&&/^TRBX\d+$/i.test(code)){createBox(code);return} const p=catalog.find(p=>p.shk===code);
    if(!box||box.closed||!p||!pending().includes(p)||(box.kind!=='Все товары'&&p.kind!==box.kind)||(box.kind==='Все товары'&&box.items.length>=60)){renderWorkspace('Товар не подходит для выбранной открытой коробки или уже собран');trainingAudio.play('error_sound');return}
    if(mode==='Коробки'&&box.kind==='Все товары'&&!p.extra){preparation={product:p,box,size:null};renderPreparation();return}
    box.items.push(code);renderWorkspace('Товар добавлен в коробку');trainingAudio.play('success_sound');
  }
  returns.insertAdjacentHTML('afterbegin','<button type="button" data-back-return>← К товарам</button>');
  returns.querySelector('[data-back-return]').onclick=showWorkspace;
  const style=document.createElement('style');style.textContent=`
.rw-close-box-dialog{box-sizing:border-box;width:600px;max-width:calc(100vw - 32px);border:1px solid #e1e1e5;border-radius:12px;padding:24px;color:#242424;background:white;font:inherit;position:fixed;margin:auto}.rw-close-box-dialog::backdrop{background:rgba(0,0,0,.54)}.rw-close-box-dialog h2{font-size:24px;line-height:30px;margin:0 24px 24px 0;font-weight:600}.rw-close-box-dialog p{font-size:16px;line-height:26px;margin:0 0 20px}.rw-close-box-x{position:absolute;right:20px;top:16px;border:0;background:transparent;font-size:26px;cursor:pointer;color:#242424}.rw-close-box-actions{display:grid;grid-template-columns:1fr 1fr;gap:24px}.rw-close-box-actions button{height:52px;border:0;border-radius:26px;font:inherit;font-weight:600;cursor:pointer;background:#a832f5;color:white}.rw-close-box-actions [data-cancel]{background:#ecd6fa;color:#a832f5}.rw-close-box-actions button:hover{filter:brightness(.95)}

  #wb-home .return-workspace{padding:10px 12px 90px;border-radius:8px;font:inherit}
  #wb-home .return-sidebar[hidden]{display:none}#wb-home .return-sidebar{display:grid;gap:12px}#wb-home .return-sidebar button{display:grid;justify-items:center;gap:5px;font-size:12px;padding:8px 0}#wb-home .return-sidebar img{width:24px;height:24px}#wb-home .return-sidebar .active{color:#a832ff;background:#f4eaff}
  .rw-layout{display:grid;grid-template-columns:180px minmax(0,1fr);gap:14px}.rw-summary{text-align:center}.rw-count{background:#eef0f3;border-radius:9px;padding:12px;text-align:right;font-size:13px}.rw-count strong{display:block;font-size:32px;font-weight:400}.rw-warning{background:#fff0e8;border:1px solid #e9b9a2;padding:12px;border-radius:8px;font-size:13px;text-align:left}.rw-toolbar,.rw-tabs,.rw-boxes{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px}.rw-toolbar select{padding:10px;border:1px solid #ccc;border-radius:8px;background:white}.rw-toolbar label{display:flex;align-items:center;gap:6px;font-size:13px}#wb-home .rw-toolbar input{width:auto}.rw-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px}.rw-card{background:#f1f2f4;border-radius:8px;padding:8px;display:grid;gap:6px;min-width:0}.rw-card svg{width:100%;height:auto}.rw-card small{font-size:12px}.rw-cell{text-align:right}.rw-cell strong{display:block;font-size:30px;font-weight:400}.rw-card button{text-align:left;padding:4px;font-size:13px}.rw-tabs .active{color:#a832ff;border-bottom:3px solid #a832ff}.rw-boxes button{border:1px solid #b9b9b9;border-radius:8px;text-align:left;padding:10px}.rw-boxes .opened{border-color:#15934c;color:#15934c}.rw-boxes .closed{border-color:#dc2448;color:#dc2448}.rw-boxes .chosen.opened{background:#15934c;color:white}.rw-boxes .chosen.closed{background:#dc2448;color:white}#wb-home .rw-primary{background:#a832f5;color:white;border-radius:22px;padding:10px 14px;margin:10px 0}.rw-empty{text-align:center;padding:80px 10px}.rw-empty img{width:140px}.return-workspace [role=status]:empty{display:none}@media(max-width:700px){.rw-layout{grid-template-columns:1fr}.rw-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
   
  #wb-home .return-workspace{background:#eef0f3;padding:12px 16px 0;overflow:hidden}
  .return-workspace .rw-layout{grid-template-columns:220px minmax(0,1fr);gap:12px;background:white;border-radius:12px;padding:12px;min-height:0;height:100%}
  .return-workspace .rw-layout>div:nth-child(2){min-width:0;min-height:0;display:flex;flex-direction:column;overflow:hidden}
  .return-workspace .rw-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;overflow:auto;align-content:start;max-height:calc(100vh - 190px)}
  .return-workspace .rw-card{padding:8px;border-radius:12px;background:#eef0f3;gap:8px}
  .return-workspace .rw-cell{padding:14px 16px 22px}.return-workspace .rw-cell strong{font-size:clamp(38px,4.5vw,72px);line-height:1.05}
  .return-workspace .rw-card svg{aspect-ratio: 3/4;height:auto;object-fit:contain}
  .return-workspace .rw-card button{font-size:clamp(16px,2vw,32px);background:white;color:#696976}.return-workspace .rw-card button strong{color:#222}
  .return-workspace .rw-toolbar{flex-shrink:0;gap:24px;padding:0 0 14px;background:white}.return-workspace .rw-toolbar select{width:244px;max-width:40%;height:48px;border:1px solid #777;border-radius:12px;font-size:15px}
  .return-workspace .rw-toolbar label{font-size:16px}.return-workspace .rw-toolbar input{width:30px!important;height:30px;accent-color:#a832ff}
  .return-workspace .rw-summary{padding:12px}.return-workspace .rw-count{padding:16px 12px;font-size:15px;border-radius:12px}.return-workspace .rw-count strong{font-size:40px}
  #wb-home .rw-primary{width:100%;padding:14px 8px;font-weight:600}.return-workspace .rw-warning{line-height:1.55;border-color:#ef916a;border-radius:16px;padding:14px;text-align:left}.rw-warning button{float:right;padding:0 5px;background:transparent}
  #wb-home .return-sidebar{gap:0}#wb-home .return-sidebar button{height:84px;border-radius:0;border-left:3px solid transparent;font-size:14px}#wb-home .return-sidebar .active{border-left-color:#a832ff;background:#eef0f3}
  .return-workspace .rw-tabs,.return-workspace .rw-boxes{background:white;border-radius:12px;padding:12px}.return-workspace .rw-tabs button{font-size:17px;border-radius:0}.return-workspace .rw-boxes button{min-height:68px;font-size:16px}.return-workspace .rw-empty{background:white;border-radius:12px;padding:100px 12px}.return-workspace .rw-empty img{width:210px}
  @media(max-width:850px){.return-workspace .rw-layout{grid-template-columns:150px minmax(0,1fr)}.return-workspace .rw-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
  @media(max-width:600px){.return-workspace .rw-layout{grid-template-columns:1fr}.return-workspace .rw-grid{max-height:none}.return-workspace .rw-layout>div:nth-child(2){overflow:visible}}
  #wb-home .return-workspace .rw-layout{grid-template-columns:207px minmax(0,1fr)}
  #wb-home .return-workspace .rw-grid{grid-template-columns:repeat(auto-fill,minmax(min(100%,232px),1fr));gap:12px}
  #wb-home .return-workspace .rw-card{align-content:start;grid-template-columns:minmax(0,1fr)}
  #wb-home .return-workspace .rw-cell{min-height:128px}
  #wb-home .return-workspace .rw-boxes [data-new]{width:56px;border:1px dashed #888;border-radius:20px;text-align:center;color:#a832ff}
  #wb-home .return-workspace .rw-tabs{padding:0 12px;min-height:54px}
  #wb-home .return-workspace .rw-tabs button{height:54px;padding:0 20px}
  #wb-home .return-workspace .rw-empty{min-height:calc(100vh - 270px);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px}
  #wb-home .return-workspace .rw-empty .rw-primary{width:auto;padding:16px 24px;background:#edd6fa;color:#a832ff}
  #wb-home .return-workspace .rw-primary:disabled{opacity:.45}
  @media(max-width:700px){#wb-home .return-workspace .rw-layout{grid-template-columns:1fr}}
   
  .rw-boxes img,.rw-card button img,.rw-summary button img{width:20px;height:20px;vertical-align:middle}
  .rw-boxes .chosen img{filter:brightness(0) invert(1)}
  .rw-boxes .home-chosen{background:#edd6fa;border-color:transparent!important}
  .rw-boxes button:hover{color:#a832ff}
  .rw-card.packed{background:white!important;padding:0!important}.rw-card.packed .rw-cell,.rw-card.packed>b,.rw-card.packed>small{display:none}
  .rw-actions{display:flex;gap:8px}.rw-actions button{border:1px solid #444;border-radius:24px;font-size:15px!important;color:#222!important;padding:10px!important}.rw-actions button:first-child{flex:1}
  .rw-card>small button{display:inline;padding:0!important}
  .rw-summary h2{font-size:26px;margin:6px 0}.rw-summary [data-label]{display:block;margin-left:auto;background:white}
  @media(hover:hover){#wb-home .return-workspace .rw-primary[data-client]:hover{background:#b451f5;color:#fff}}#wb-home .return-workspace .rw-primary[data-client]{transition:background-color .12s ease}
  @media(hover:hover){#wb-home .return-workspace .rw-actions button[data-action]:hover{background:#222!important;color:#fff!important;border-color:#222!important}}#wb-home .return-workspace .rw-actions button[data-action]{background:#fff;font-weight:600;transition:background-color .12s,color .12s}
  #wb-home .return-workspace .rw-actions{position:relative;min-width:0;margin:-62px 8px 10px;gap:8px;align-items:center;z-index:1}
#wb-home .return-workspace .rw-actions button{height:44px;background:white;border:1px solid #222;border-radius:24px;padding:0 12px!important;font-size:15px!important;display:flex;align-items:center;justify-content:center;white-space:nowrap}
#wb-home .return-workspace .rw-actions [data-zoom]{width:46px;height:46px;flex:0 0 46px;padding:0!important}
#wb-home .return-workspace .rw-actions [data-zoom] svg{width:24px;height:24px;aspect-ratio:1}
@media(hover:hover){#wb-home .return-workspace .rw-actions [data-action]:hover{background:#222!important;color:white!important}}
  #wb-home .return-workspace .rw-actions [data-action]{justify-content:flex-start;min-width:0;gap:6px;padding:0 8px!important;white-space:normal;line-height:1.15}
#wb-home .return-workspace .rw-actions [data-action] .rw-dots{width:14px;height:20px;flex:0 0 14px;aspect-ratio:auto}
  #wb-home .return-workspace .rw-actions [data-zoom]{width:48px;height:46px;flex:0 0 48px;border-radius:20px!important;background:#fff;color:#222!important}
@media(hover:hover){#wb-home .return-workspace .rw-actions [data-zoom]:hover{color:#a832f5!important;background:#fff!important;border-color:#222!important}}
  #wb-home .return-workspace .rw-copy-icon{position:relative;display:inline-flex;vertical-align:middle;align-items:center}
#wb-home .return-workspace .rw-copy-tip{display:none;position:absolute;bottom:calc(100% + 14px);left:50%;transform:translateX(-50%);background:rgba(34,34,34,.92);color:white;font-size:14px;font-weight:400;line-height:20px;padding:16px;white-space:nowrap;border-radius:8px;z-index:20;pointer-events:none}
#wb-home .return-workspace .rw-copy-tip:after{content:'';position:absolute;top:100%;left:50%;transform:translateX(-50%);border:8px solid transparent;border-top-color:rgba(34,34,34,.92)}
@media(hover:hover){#wb-home .return-workspace .rw-copy-icon:hover .rw-copy-tip{display:block}#wb-home .return-workspace .rw-copy-icon:hover img{filter:brightness(0) saturate(100%) invert(30%) sepia(95%) saturate(3500%) hue-rotate(260deg)}}
  #wb-home .return-workspace .rw-product-name{position:relative;display:block;min-width:0;font-size:16px;font-weight:400;background:white;padding:4px 8px;grid-row:auto}
#wb-home .return-workspace .rw-name-text{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#wb-home .return-workspace .rw-name-tip{display:none;position:absolute;bottom:calc(100% + 10px);left:50%;transform:translateX(-50%);width:calc(100% + 36px);max-width:440px;background:rgba(34,34,34,.91);color:#fff;font-size:16px;font-weight:600;line-height:24px;padding:14px 16px;border-radius:8px;white-space:normal;z-index:30;pointer-events:none;box-sizing:border-box}
#wb-home .return-workspace .rw-name-tip:after{content:'';position:absolute;top:100%;left:50%;transform:translateX(-50%);border:8px solid transparent;border-top-color:rgba(34,34,34,.91)}
@media(hover:hover){#wb-home .return-workspace .rw-product-name:hover{color:#a832f5}#wb-home .return-workspace .rw-product-name:hover .rw-name-tip{display:block}}
#wb-home .return-workspace .rw-product-name:focus-visible .rw-name-tip{display:block}
  #wb-home .return-workspace .rw-actions [data-zoom]{position:relative;overflow:visible}
#wb-home .return-workspace .rw-zoom-tip{display:none;position:absolute;bottom:calc(100% + 12px);left:50%;transform:translateX(-50%);background:rgba(34,34,34,.92);color:white;font-size:14px;font-weight:400;line-height:20px;padding:14px 16px;border-radius:8px;white-space:nowrap;z-index:40;pointer-events:none}
#wb-home .return-workspace .rw-zoom-tip:after{content:'';position:absolute;top:100%;left:50%;transform:translateX(-50%);border:8px solid transparent;border-top-color:rgba(34,34,34,.92)}
@media(hover:hover){#wb-home .return-workspace [data-zoom]:hover .rw-zoom-tip{display:block}}
#wb-home .return-workspace [data-zoom]:focus-visible .rw-zoom-tip{display:block}
  #wb-home .return-workspace .rw-zoom-tip{display:none!important}
#wb-home .return-workspace .rw-card>small .rw-copy-tip{bottom:calc(100% + 14px);padding:16px}
  #wb-home .return-workspace .rw-product-info{display:flex;flex-direction:column;align-items:stretch;gap:6px;min-width:0;background:#fff;border-radius:0 0 10px 10px;padding:4px 8px 7px;overflow:visible}
#wb-home .return-workspace .rw-product-info>button{display:flex;align-items:center;justify-content:flex-start;gap:5px;font-size:clamp(16px,1.55vw,28px);font-weight:600;line-height:1.15;padding:0!important;border:0;background:transparent;color:#696976;text-align:left;flex-wrap:wrap;overflow-wrap:anywhere}
#wb-home .return-workspace .rw-product-info>.rw-product-name{padding:0!important;font-size:16px;line-height:22px;font-weight:400}
#wb-home .return-workspace .rw-product-info>small{display:flex;align-items:center;gap:5px;font-size:16px;line-height:22px;color:#444;padding:0;flex-wrap:wrap;overflow-wrap:anywhere}
#wb-home .return-workspace .rw-product-info>small button{padding:0!important;border:0;background:transparent;font-size:16px;line-height:1}
#wb-home .return-workspace .rw-product-info .rw-copy-icon img{width:20px;height:20px}
#wb-home .return-workspace .rw-card.packed .rw-product-info>.rw-product-name,#wb-home .return-workspace .rw-card.packed .rw-product-info>small{display:none}
  #wb-home .return-sidebar{width:100px;gap:0;margin:16px 0 0;padding:0;background:#fff}
#wb-home .return-sidebar button{box-sizing:border-box;width:100%;height:84px;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:7px;padding:0;border:0;border-left:3px solid transparent;border-radius:0;background:#fff;color:#222;font-size:15px;font-weight:400;line-height:20px}
#wb-home .return-sidebar .active{border-left-color:#a832ff;background:#eef0f3;color:#a832ff}
#wb-home .return-sidebar .rw-side-icon{position:relative;display:block;width:24px;height:24px}
#wb-home .return-sidebar img{width:24px;height:24px;display:block}
#wb-home .return-sidebar .active img{filter:brightness(0) saturate(100%) invert(34%) sepia(98%) saturate(3200%) hue-rotate(260deg)}
#wb-home .return-sidebar .rw-side-count{position:absolute;top:-5px;left:13px;background:#ff855f;color:white;font-size:11px;line-height:16px;min-width:18px;padding:0 3px;border-radius:10px;border:1px solid white}
#wb-home .return-sidebar .rw-side-count[hidden]{display:none}
  #wb-home aside:has(.return-sidebar:not([hidden])) > button[aria-label="Добавить пользователя"]{display:none!important}
  #wb-home .rw-dropdown{position:relative;width:244px;max-width:40%;flex-shrink:0;z-index:5}
#wb-home .rw-dropdown:has([aria-expanded="true"]){z-index:100}
#wb-home .rw-dropdown-trigger{width:100%;height:48px;border:1px solid #777;border-radius:12px;background:#fff;color:#222;display:flex;align-items:center;justify-content:space-between;padding:0 16px;font-size:15px;text-align:left}
#wb-home .rw-dropdown-trigger img{width:16px;height:16px}
#wb-home .rw-dropdown-trigger[aria-expanded="true"] img{transform:rotate(180deg)}
#wb-home .rw-dropdown-menu{position:absolute;top:calc(100% + 4px);left:0;width:100%;background:#fff;border-radius:12px;box-shadow:0 5px 12px #0004;overflow:auto;max-height:min(480px,65vh);z-index:100}
#wb-home .rw-dropdown-menu[hidden]{display:none}
#wb-home .rw-dropdown-menu button{display:block;width:100%;height:48px;text-align:left;background:white;color:#222;border:0;border-bottom:1px solid #eee;border-radius:0;padding:0 16px;font-size:14px;font-weight:400}
#wb-home .rw-dropdown-menu button:last-child{border-bottom:0}
#wb-home .rw-dropdown-menu button.selected{color:#a832f5}
#wb-home .rw-dropdown-menu button:hover,#wb-home .rw-dropdown-menu button:focus-visible{background:#ead5fa}
  #wb-home .rw-toolbar label{display:flex;align-items:center;gap:16px;font-size:16px;line-height:24px;color:#222;cursor:pointer}
#wb-home .rw-toolbar input[data-extra]{appearance:none;-webkit-appearance:none;box-sizing:border-box;width:32px!important;height:32px;min-width:32px;flex:0 0 32px;margin:0;padding:0;border:2px solid #b9b9bd;border-radius:4px;background:#fff;cursor:pointer;position:relative}
#wb-home .rw-toolbar input[data-extra]:checked{background:#a832ff;border-color:#a832ff}
#wb-home .rw-toolbar input[data-extra]:checked:after{content:'';position:absolute;left:9px;top:5px;width:8px;height:14px;border:solid white;border-width:0 1.5px 1.5px 0;transform:rotate(45deg)}
#wb-home .rw-toolbar input[data-extra]:focus-visible{outline:2px solid #a832ff;outline-offset:3px}
  #wb-home .return-workspace .rw-box-detail{background:#fff;border-radius:12px;padding:12px}
#wb-home .return-workspace .rw-box-detail .rw-layout{grid-template-columns:195px minmax(0,1fr);gap:24px}
#wb-home .return-workspace .rw-box-notice{display:flex;align-items:center;justify-content:space-between;background:#dce9fa;border:1px solid #3888dc;border-radius:16px;padding:12px 15px;margin-bottom:19px;font-size:16px;color:#222}
#wb-home .rw-box-notice button{border:0;background:transparent;font-size:22px}
#wb-home .return-workspace .rw-boxes [data-new]:has(.rw-create-plus){width:103px;border-radius:16px;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#222;font-weight:600;gap:2px;background:white}
#wb-home .rw-create-plus{font-size:26px;font-weight:400;line-height:24px}
#wb-home .return-workspace .rw-boxes button[data-box]{min-width:150px;color:#222;background:#fff;border-radius:12px}
#wb-home .return-workspace .rw-boxes button.chosen.opened{background:#15934c;color:white}
#wb-home .return-workspace .rw-boxes button.chosen.closed{background:#d10c36;color:white}
@media(max-width:700px){#wb-home .return-workspace .rw-box-detail .rw-layout{grid-template-columns:1fr;gap:12px}}
#wb-home .rw-box-detail .rw-card{position:relative}
#wb-home .rw-box-detail .rw-unpack{position:absolute;right:8px;top:8px;width:64px;height:40px;border:1px solid #222;border-radius:24px;background:white;color:#222;text-align:center;font-size:22px;z-index:2}
#wb-home .rw-box-detail .rw-unpack:hover{color:#a832ff}
#wb-home .rw-box-detail .rw-count strong{font-size:38px}
#wb-home .rw-box-detail .rw-summary .rw-primary{width:100%;height:52px}
  #wb-home .return-workspace .rw-boxes [data-new]:has(.rw-create-plus){box-sizing:border-box;width:103px;height:70px;min-height:70px;border:1.5px dashed #888;border-radius:16px;background:#fff;color:#222;gap:0;padding:8px 0;font-size:16px;font-weight:600;line-height:20px}
#wb-home .return-workspace .rw-create-plus{font-size:0;width:24px;height:24px;position:relative;display:block}
#wb-home .return-workspace .rw-create-plus:before,#wb-home .return-workspace .rw-create-plus:after{content:'';position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:currentColor;border-radius:1px}
#wb-home .return-workspace .rw-create-plus:before{width:18px;height:1.5px}
#wb-home .return-workspace .rw-create-plus:after{width:1.5px;height:18px}
  @media(hover:hover){#wb-home .return-workspace .rw-boxes [data-new]:has(.rw-create-plus):hover{color:#a832ff!important;border-color:#c879ff!important;background:#fff!important}}
  #wb-home .return-workspace .rw-boxes button[data-new]:has(.rw-create-plus){border:1.5px dashed #888!important;background:#fff!important;color:#222!important}
@media(hover:hover){#wb-home .return-workspace .rw-boxes button[data-new]:has(.rw-create-plus):hover{border-color:#c879ff!important;color:#a832ff!important}}
  #wb-home .rw-box-detail .rw-summary{box-sizing:border-box;width:195px;padding:4px 0 0;text-align:right;align-self:start}
#wb-home .rw-box-detail .rw-summary>small{display:block;padding-right:12px;font-size:14px;line-height:20px;font-weight:400;color:#222}
#wb-home .rw-box-detail .rw-summary>h2{font-size:26px;line-height:32px;font-weight:600;color:#45454f;margin:3px 12px 0 0}
#wb-home .rw-box-detail .rw-summary>[data-label]{display:flex;align-items:center;justify-content:center;width:40px;height:36px;margin:0 4px 0 auto;padding:0;border:0;background:white}
#wb-home .rw-box-detail .rw-summary>[data-label]:hover img{filter:invert(35%) sepia(95%) saturate(3500%) hue-rotate(260deg)}
#wb-home .rw-box-detail .rw-box-date{display:flex;align-items:center;justify-content:center;gap:5px;font-size:15px;line-height:22px;margin:0;padding:0;color:#222;white-space:nowrap}
#wb-home .rw-box-detail .rw-box-date.opened{border-top:2px solid #eef0f3;margin-top:8px;padding-top:20px}
#wb-home .rw-box-detail .rw-box-date img{width:22px;height:22px;filter:invert(42%) sepia(90%) saturate(550%) hue-rotate(100deg)}
#wb-home .rw-box-detail .rw-box-date.closed img{filter:invert(15%) sepia(90%) saturate(4500%) hue-rotate(340deg)}
#wb-home .rw-box-detail .rw-count{box-sizing:border-box;width:195px;height:96px;margin-top:24px;padding:15px 12px 10px;border-radius:12px;background:#eef0f3;font-size:15px;line-height:20px;text-align:right;color:#222}
#wb-home .rw-box-detail .rw-count strong{font-size:40px;line-height:48px;font-weight:400;white-space:nowrap}
#wb-home .rw-box-detail .rw-summary .rw-primary{box-sizing:border-box;width:195px;height:52px;margin:16px 0 0;border:0;border-radius:28px;font-size:15px;font-weight:600;background:#a832f5;color:white}
#wb-home .rw-box-detail .rw-summary .rw-primary:hover:not(:disabled){background:#b454f7}
#wb-home .rw-box-detail .rw-summary .rw-primary:disabled{opacity:.45}
  #wb-home .return-workspace .rw-box-detail .rw-card.packed .rw-product-info{padding:8px 8px 4px;gap:6px;border-radius:0;background:#fff}
#wb-home .return-workspace .rw-box-detail .rw-card.packed .rw-product-info>.rw-product-name{display:block;position:relative;font-size:16px;line-height:22px;font-weight:400;color:#222}
#wb-home .return-workspace .rw-box-detail .rw-card.packed .rw-product-info>small{display:none}
#wb-home .return-workspace .rw-box-detail .rw-card.packed .rw-product-info>button{line-height:1.25;color:#696976}
#wb-home .return-workspace .rw-box-detail .rw-card.packed .rw-product-info>button>strong{color:#222;font-weight:600}
#wb-home .return-workspace .rw-box-detail .rw-card.packed .rw-name-text{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#wb-home .return-workspace .rw-box-detail .rw-card.packed .rw-product-name:hover{color:#a832ff}
  #wb-home .rw-box-detail .rw-box-date svg{width:22px;height:22px;flex:none}
#wb-home .rw-box-detail .rw-summary>[data-label]{color:#222!important;opacity:1!important;visibility:visible!important}
#wb-home .rw-box-detail .rw-summary>[data-label] svg{width:22px;height:22px;display:block;opacity:1!important;visibility:visible!important;flex:none}
#wb-home .rw-box-detail .rw-summary>[data-label]:hover{color:#a832ff!important}
#wb-home .return-workspace .rw-boxes{overflow:visible}
#wb-home .return-workspace .rw-box-copy{display:inline-flex;position:relative;vertical-align:middle;width:22px;height:22px;color:inherit;align-items:center;justify-content:center}
#wb-home .return-workspace .rw-box-copy svg{width:22px;height:22px;display:block}
#wb-home .return-workspace .rw-box-copy-tip{display:none;position:absolute;bottom:calc(100% + 13px);left:50%;transform:translateX(-50%);background:rgba(34,34,34,.91);color:white;border-radius:8px;padding:17px 16px;font-size:14px;line-height:18px;font-weight:400;white-space:nowrap;z-index:100;pointer-events:none}
#wb-home .return-workspace .rw-box-copy-tip:after{content:'';position:absolute;top:100%;left:50%;transform:translateX(-50%);border:8px solid transparent;border-top-color:rgba(34,34,34,.91);border-bottom:0}
#wb-home .return-workspace .rw-box-copy:hover{color:#a832ff}
#wb-home .return-workspace .rw-box-copy:hover .rw-box-copy-tip{display:block}
#wb-home .rw-box-detail .rw-summary>[data-label]{position:relative;overflow:visible}
#wb-home .rw-label-tip{display:none;position:absolute;top:calc(100% + 6px);left:50%;transform:translateX(-50%);background:rgba(34,34,34,.91);color:#fff;border-radius:8px;padding:17px 16px;font-size:14px;line-height:18px;font-weight:400;white-space:nowrap;z-index:100;pointer-events:none}
#wb-home .rw-label-tip:before{content:'';position:absolute;bottom:100%;left:50%;transform:translateX(-50%);border:8px solid transparent;border-bottom-color:rgba(34,34,34,.91);border-top:0}
#wb-home [data-label]:hover .rw-label-tip{display:block}
#wb-home .rw-box-detail .rw-unpack{display:flex;align-items:center;justify-content:center;overflow:visible}
#wb-home .rw-box-detail .rw-unpack svg{width:20px;height:20px;flex:none}
#wb-home .rw-box-detail .rw-unpack:hover{background:#222;color:#fff;border-color:#222;z-index:10}
#wb-home .rw-box-detail .rw-unpack-tip{display:none;position:absolute;top:calc(100% + 13px);left:50%;transform:translateX(-50%);box-sizing:border-box;width:144px;padding:17px 16px;background:rgba(34,34,34,.91);color:#fff;border-radius:8px;font-size:14px;line-height:20px;font-weight:400;text-align:left;white-space:nowrap;pointer-events:none}
#wb-home .rw-box-detail .rw-unpack-tip:before{content:'';position:absolute;bottom:100%;left:50%;transform:translateX(-50%);border:8px solid transparent;border-bottom-color:rgba(34,34,34,.91);border-top:0}
#wb-home .rw-box-detail .rw-unpack:hover .rw-unpack-tip{display:block}
#wb-home .rw-box-detail .rw-card:has(.rw-unpack:hover){overflow:visible;z-index:11}
#wb-home .rw-tabs{overflow:visible;position:relative;z-index:12}
#wb-home .rw-category-help{display:inline-flex;position:relative;vertical-align:middle;margin-left:6px;width:20px;height:20px;color:#242424;align-items:center;justify-content:center}
#wb-home .rw-category-help svg{width:20px;height:20px}
#wb-home .rw-category-help:hover,#wb-home .rw-category-help:focus-visible{color:#a832ff}
#wb-home .rw-category-tip{display:none;position:absolute;top:calc(100% + 12px);left:50%;transform:translateX(-50%);background:rgba(34,34,34,.91);color:white;border-radius:8px;padding:16px;font-size:14px;line-height:20px;font-weight:400;text-align:left;white-space:nowrap;pointer-events:none;z-index:100}
#wb-home .rw-category-tip:before{content:'';position:absolute;bottom:100%;left:50%;transform:translateX(-50%);border:8px solid transparent;border-bottom-color:rgba(34,34,34,.91);border-top:0}
#wb-home .rw-category-help:hover .rw-category-tip,#wb-home .rw-category-help:focus-visible .rw-category-tip{display:block}
#wb-home .rw-mp-help{width:18px;height:18px}
#wb-home .rw-mp-help svg{width:18px;height:18px}
#wb-home .rw-mp-help .rw-category-tip{top:50%;left:calc(100% + 13px);transform:translateY(-50%)}
#wb-home .rw-mp-help .rw-category-tip:before{top:50%;bottom:auto;left:auto;right:100%;transform:translateY(-50%);border:8px solid transparent;border-right-color:rgba(34,34,34,.91);border-left:0}
#wb-home .return-workspace .rw-boxes button[data-new]:has(.rw-home-glyph){box-sizing:border-box;width:56px;min-width:56px;height:70px;min-height:70px;padding:0;display:flex;align-items:center;justify-content:center;border:1.5px dashed #888!important;border-radius:20px;background:#fff!important;color:#242424!important}
#wb-home .return-workspace .rw-boxes button[data-new] .rw-home-glyph{display:block;width:24px;height:24px;flex:none}
#wb-home .return-workspace .rw-boxes button[data-new]:has(.rw-home-glyph):hover{border-color:#c879ff!important;color:#a832ff!important}
#wb-home .return-workspace .rw-boxes button[data-new].home-chosen:has(.rw-home-glyph){background:#edd6fa!important;border-color:transparent!important;color:#a832ff!important}
#wb-home .rw-box-home{position:relative}
#wb-home .rw-box-home .rw-whats-new{position:absolute;top:24px;right:24px;display:flex;align-items:center;justify-content:center;gap:8px;width:198px;height:45px;border:1px solid #222;border-radius:24px;background:#fff;color:#222;font-size:15px;font-weight:600;cursor:pointer}
#wb-home .rw-whats-new svg{width:24px;height:24px}
#wb-home .rw-box-home .rw-whats-new:hover{background:#222;color:#fff}
.rw-changes-dialog{box-sizing:border-box;width:min(600px,calc(100vw - 32px));max-height:calc(100vh - 32px);border:1px solid #ddd;border-radius:12px;padding:24px;color:#242424;background:white;font-family:inherit;text-align:left;overflow:auto}
.rw-changes-dialog::backdrop{background:rgba(0,0,0,.53)}
.rw-changes-dialog h2{font-size:24px;line-height:30px;margin:0 32px 24px 0;font-weight:600}
.rw-changes-dialog h3{font-size:18px;line-height:24px;margin:0 0 8px;font-weight:600}
.rw-changes-dialog p{font-size:15px;line-height:24px;margin:0 0 24px}
.rw-changes-dialog ul{font-size:15px;line-height:24px;margin:0 0 22px;padding-left:13px;list-style:disc}
.rw-changes-dialog li{margin-bottom:8px;padding:0}
.rw-changes-dialog .rw-changes-x{position:absolute;right:20px;top:18px;border:0;background:transparent;color:#242424;font-size:26px;cursor:pointer}
.rw-changes-dialog .rw-changes-close{display:block;width:100%;height:53px;border:0;border-radius:20px;background:#a832f5;color:white;font:600 16px inherit;font-family:inherit;font-size:16px;font-weight:600;cursor:pointer}
.rw-changes-dialog .rw-changes-close:hover{background:#b253fa}
 .rw-changes-dialog.rw-mp-guide{width:min(700px,calc(100vw - 32px));padding:24px 24px 19px}
.rw-mp-guide ol{margin:0 0 22px;padding-left:16px;font-size:15px;line-height:24px}
.rw-mp-guide ol li{margin-bottom:8px}
.rw-mp-diagram{height:216px;display:flex;border:1px solid #ddd;border-radius:8px;overflow:hidden;background:#eef0f3;font-size:10px}
.rw-mp-diagram aside{width:58px;background:white;flex:none;text-align:center}
.rw-mp-diagram aside div{height:51px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px}
.rw-mp-diagram img{width:15px;height:15px}
.rw-mp-diagram aside .active{color:#a832ff;background:#eef0f3;border-left:2px solid #a832ff}
.rw-mp-diagram section{flex:1;padding:0 12px 0 9px;display:flex;flex-direction:column;min-width:0}
.rw-mp-diagram header{text-align:center;height:39px;padding-top:12px;box-sizing:border-box}
.rw-mp-diagram nav{background:white;border-radius:8px;padding:12px 14px}
.rw-mp-diagram span{color:#a832ff}
.rw-mp-diagram article{position:relative;background:white;border-radius:8px;margin-top:8px;flex:1;color:#f000ff}
.rw-mp-diagram article i,.rw-mp-diagram article b{position:absolute;font-size:38px;line-height:1;font-style:normal}
.rw-mp-diagram article i{left:0;top:38px}.rw-mp-diagram article b{left:125px;top:0}
.rw-mp-guide .rw-mp-more{display:block;background:none;border:0;color:#a832ff;padding:0;margin:24px 0 26px;font-size:15px;cursor:pointer}
#wb-home .rw-boxes .rw-mp-how{width:138px;height:70px;border:1.5px dashed #888;border-radius:18px;background:white;display:flex;flex-direction:column;align-items:center;justify-content:center;font-weight:600;gap:4px}
#wb-home .rw-boxes .rw-mp-how:hover{color:#a832ff;border-color:#a832ff}
#wb-home .rw-mp-blank{min-height:60vh}
.rw-changes-dialog.rw-mp-guide{max-height:min(616px,calc(100vh - 32px))}
.rw-mp-guide .rw-mp-extra[hidden]{display:none}
.rw-mp-guide .rw-mp-extra{font-size:14px;line-height:21px;padding-left:24px;margin:-14px 0 22px}
.rw-mp-guide .rw-mp-extra li{margin-bottom:7px}
.rw-mp-guide .rw-mp-more[aria-expanded="true"]{margin-bottom:24px}
.rw-mp-guide .rw-changes-x{position:sticky;float:right;top:0;right:0;z-index:2;background:white;line-height:24px}
.rw-mp-toast{position:fixed;bottom:32px;left:50%;transform:translateX(-50%);z-index:100000;display:flex;align-items:center;gap:16px;box-sizing:border-box;max-width:calc(100vw - 32px);width:max-content;min-height:48px;padding:12px 18px;border-radius:8px;background:#2c80f5;color:#fff;font-family:inherit;font-size:16px;font-weight:600;line-height:24px}
.rw-mp-toast svg{width:20px;height:20px;flex:none}
.rw-mp-toast button{border:0;background:transparent;color:#fff;font-size:22px;line-height:24px;padding:0 4px;cursor:pointer}
#wb-home .rw-carton-boxes [data-carton-create]{width:103px;height:70px;border:1.5px dashed #888;border-radius:14px;background:white;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;color:#222}
#wb-home .rw-carton-boxes [data-carton-create]:hover{color:#a832ff;border-color:#a832ff}
#wb-home .rw-carton-boxes [data-carton-id]{min-width:160px}
.rw-carton-card{width:calc((100% - 24px)/3);min-width:160px}
.rw-carton-picture{aspect-ratio:398/554;background:#f6f6f8;border-radius:12px;display:grid;place-items:center}
.rw-carton-picture svg{width:44%;height:auto}
.rw-carton-caption{padding:12px 8px;display:grid;gap:8px;font-size:16px}
.rw-carton-caption strong{font-size:30px;font-weight:400}
.rw-carton-dialog input{box-sizing:border-box;width:48%;height:48px;border:1px solid #888;border-radius:12px;padding:0 15px;font:inherit;margin:0 0 24px}
.rw-carton-buttons{display:grid;grid-template-columns:1fr 1fr;gap:24px}
.rw-carton-buttons button{height:52px;border:0;border-radius:24px;font:inherit;font-weight:600;cursor:pointer}
.rw-carton-buttons .rw-carton-back{background:#edd7fb;color:#a832ff}
.rw-carton-buttons .rw-changes-close{margin:0}
.rw-carton-buttons .rw-changes-close:disabled{opacity:.45;cursor:default}

#wb-home .rw-util-layout{background:#fff;border-radius:12px;min-height:calc(100vh - 67px);box-sizing:border-box;padding:16px 12px;display:grid;grid-template-columns:195px minmax(0,1fr);gap:24px}
#wb-home .rw-util-layout .rw-count{height:96px;box-sizing:border-box;padding:14px 12px;border-radius:12px;font-size:16px}
#wb-home .rw-util-layout .rw-count strong{font-size:40px;line-height:1.2}
#wb-home .rw-util-layout .rw-primary{width:100%;height:48px;margin:16px 0 0;border:0;border-radius:28px;background:#d7a4fa;color:#f4e3ff;font-weight:600;cursor:default;opacity:1;pointer-events:none}
#wb-home .rw-util-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:20px;padding:0 0 12px;font-size:18px;color:#222}
#wb-home .rw-util-empty img{width:200px;height:200px;object-fit:contain}
@media(max-width:700px){#wb-home .rw-util-layout{grid-template-columns:1fr;min-height:70vh}#wb-home .rw-util-empty{min-height:300px}}

#wb-home .rw-prep{background:white;border-radius:12px;padding:24px;min-height:calc(100vh - 68px);box-sizing:border-box;color:#222}
.rw-prep>button{background:none;border:0;font:inherit;padding:4px 0}.rw-prep h2{font-size:24px;margin:26px 0 24px}.rw-prep-grid{display:grid;grid-template-columns:305px minmax(0,1fr);gap:24px;align-items:start}.rw-prep-product,.rw-prep-steps section{border-radius:14px;background:white;box-shadow:0 3px 22px #0000000a;overflow:hidden}.rw-prep-photo{height:344px;background:#f6f6f8;position:relative;display:grid;place-items:center}.rw-prep-photo svg{width:90%;height:auto}.rw-prep-photo button{position:absolute;bottom:16px;right:16px;background:white;border-radius:50%;width:44px;height:44px;font-size:26px}.rw-prep-info{padding:16px 8px}.rw-prep-info strong{font-size:32px;color:#70707c}.rw-prep-info b{color:#222}.rw-prep-info p{margin:8px 0;font-size:17px}.rw-prep-info button{background:none;padding:0;vertical-align:middle}.rw-prep-info img{width:20px;height:20px}.rw-prep-steps{display:grid;gap:16px}.rw-prep-steps section{padding:16px}.rw-prep-steps h3{display:flex;align-items:center;gap:10px;font-size:18px;margin:0;font-weight:600}.rw-prep-steps i{font-style:normal;border-radius:50%;background:#efdafa;color:#a832ff;width:24px;height:24px;display:grid;place-items:center;flex-shrink:0}.rw-prep-options{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:16px}.rw-prep-options label{display:flex;align-items:center;gap:8px;background:#f0f0f2;border-radius:12px;padding:8px 12px;font-size:17px;cursor:pointer}.rw-prep-options label:last-child{grid-column:1/-1}#wb-home .rw-prep-options input{width:32px;height:32px;margin:0;accent-color:#a832ff}.rw-prep-qr{width:202px;height:220px;margin:36px auto 0;position:relative;display:grid;place-items:center;background:linear-gradient(#efdafa,#efdafa) top left/22px 4px no-repeat,linear-gradient(#efdafa,#efdafa) top right/22px 4px no-repeat,linear-gradient(#efdafa,#efdafa) bottom left/22px 4px no-repeat,linear-gradient(#efdafa,#efdafa) bottom right/22px 4px no-repeat}.rw-prep-qr img{width:145px;height:145px}.rw-prep-qr span{position:absolute;width:145px;height:3px;background:#b54bff;animation:rwPrepScan 2s ease-in-out infinite alternate;top:36px}@keyframes rwPrepScan{to{transform:translateY(145px)}}#wb-home .return-sidebar button:disabled{opacity:.35;pointer-events:none}@media(max-width:800px){.rw-prep-grid{grid-template-columns:1fr}.rw-prep-options{grid-template-columns:1fr}}

#wb-home .return-workspace .rw-prep{text-align:left;min-width:0;width:100%;max-width:100%;box-sizing:border-box}
#wb-home .return-workspace .rw-prep>button[data-prep-back]{display:flex;align-items:center;justify-content:flex-start;width:max-content;max-width:100%;margin:0 auto 0 0;text-align:left;color:#222;background:transparent;border:0;cursor:pointer;font-weight:400}
#wb-home .return-workspace .rw-prep>button[data-prep-back]:hover{color:#a832ff}
#wb-home .return-workspace .rw-prep h2{text-align:left}
#wb-home .return-workspace .rw-prep-grid{grid-template-columns:minmax(0,305px) minmax(0,1fr)}
#wb-home .return-workspace .rw-prep-steps{min-width:0}
#wb-home .return-workspace .rw-prep-options{grid-template-columns:repeat(3,minmax(0,1fr))}
@media(max-width:800px){#wb-home .return-workspace .rw-prep-grid{grid-template-columns:1fr}}

#wb-home .return-workspace .rw-prep > h2{display:block!important;text-align:left!important;align-self:stretch!important;justify-self:start!important;width:100%!important;max-width:100%;margin-left:0!important;margin-right:0!important;padding-left:0!important;box-sizing:border-box}

.rw-mp-toast.rw-package-warning{background:#ff805c;bottom:32px;gap:16px;font-weight:600;min-height:48px}
`;document.head.append(style);
  function open(label) {
    activeTab = label;
    issue.hidden = label !== 'Выдача' || !identified;
    returns.hidden = true;
    workspace.hidden = label !== 'Возврат'; sidebar.hidden = workspace.hidden;
    if(label==='Возврат')showWorkspace();
  }

  nav.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button?.matches('.tab, .shipment')) return;
    open(button.getAttribute('aria-label'));
    if (activeTab === 'Выдача' || activeTab === 'Возврат') {
      nav.querySelectorAll('.tab').forEach(tab => tab.classList.toggle('active', tab === button));
    }
  });
  nav.querySelectorAll('[aria-label="Возврат"] .nav-badge').forEach(b=>{if(b!==badge)b.remove()});renderWorkspace();
  open('Выдача');

  function scanContext() {
    if (!workspace.hidden&&preparation) return {panel:workspace,options:[['99000000001','Новый учебный стикер']],scan:scanWorkspace};
    if (!workspace.hidden) return {panel:workspace,options:[['TRBX'+String(Math.max(999,...boxes.map(b=>Number(b.id)||999))+1),'Новая учебная коробка'],...boxes.map(b=>[b.id,'Учебная коробка']),...pending().map(p=>[p.shk,p.name])],scan:scanWorkspace};
    if (!returns.hidden) return {panel:returns,options:crStep===1?[[customer.qr,'QR учебного клиента']]:products.map(({shk,name})=>[shk,name]),scan:crScan};
    if (activeTab !== 'Выдача') return null;
    const clientOptions = customers.filter(c => !completedClients.has(c)).map(c => [c.qr, c.courier ? 'Курьер · ' + c.cell : 'Клиент · ' + c.cell]);
    if (!identified || completed) {
      return { panel: identified ? issue : landing, options: clientOptions, scan: identify };
    }
    const requiresLessonScan = customerLessonScanning || (customer.courier && courierLessonStep === 'scan');
    const scanProducts = requiresLessonScan ? products.filter(p => !states.has(p.shk)) : products;
    return {
      panel: issue,
      options: [...scanProducts.map(({shk, name}) => [shk, name]), ...(requiresLessonScan ? [] : clientOptions)],
      scan(code) {
        if (!requiresLessonScan && clientForCode(code)) return identify(code);
        issue.querySelector('[role=status]').classList.remove('ho-order-notice');
        const product = products.find(({shk}) => shk === code || String(200000000000 + Number(shk)) === code);
        if (!product) {
          if (requiresLessonScan) trainingAudio.play('error_sound', {setting: 'phrase-6'});
          scanError=true;scanNotice='<b>Товар другого клиента</b><p>Товар принадлежит другому клиенту. Положите его на ячейку 153</p>';renderOrder();
          return;
        }
        if (!states.has(product.shk)) {states.set(product.shk, 'checked');scannedOrder.push(product);} scanError=false;scanNotice='<b>Товар отсканирован!</b><p>Отсканируйте следующий товар</p>';
        message(issue, product.name + ' · товар проверен.');
        trainingAudio.play('success_sound', {setting: 'phrase-6'});
        renderOrder();
      },
    };
  }

  const itStyle=document.createElement('style');itStyle.textContent=`
#wb-home .customer-training:has(.it-grid){padding:0;background:transparent;width:100%;max-width:none}#wb-home .customer-training:has(.it-grid)>h1,#wb-home .customer-training:has(.it-grid)>p{display:none}#wb-home .it-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;text-align:left;height:calc(100vh - 90px);min-height:450px;color:#222}#wb-home .it-grid>section{background:white;border-radius:12px;padding:16px;min-width:0;display:flex;flex-direction:column;overflow:hidden}#wb-home .it-heading{font-size:24px;margin:6px 0 12px}#wb-home .it-heading b{font-size:30px;font-weight:400}.it-info,.it-notice,.it-unpaid{border:1px solid #3986dd;background:#dfeafa;border-radius:16px;padding:10px 16px;font-size:17px;margin-bottom:12px}.it-info p,.it-notice p{margin:6px 0 0}.it-info button{float:right;background:none;border:0}.it-cell{background:#eef0f3;border-radius:12px;padding:12px;font-size:20px;margin-bottom:24px}.it-cell strong{font-size:100px;line-height:1}.it-notice{background:#eaffef;border-color:#25985a}.it-notice.error{background:#ffe9ed;border-color:#c80032}.it-unpaid{background:#ffebe3;border-color:#ef926c;margin:12px 0 20px}.it-tabs{display:flex;gap:8px;margin-bottom:24px}.it-tabs button,.it-actions button,.it-final button{border:1px solid #222;background:white;border-radius:24px;padding:12px 20px;font-weight:600;cursor:pointer}.it-tabs button{border-radius:12px}.it-tabs .selected,.it-final .selected{background:#efdafa;color:#a832ff;border-color:transparent}.it-list{overflow:auto;min-height:0;flex:1}.it-card{display:grid;grid-template-columns:34% minmax(0,1fr);gap:24px;background:#fafafa;border-radius:12px;padding:12px;margin-bottom:12px;min-height:280px}.it-card strong{font-size:32px;color:#85858e}.it-card strong b{color:#222}.it-card p{margin:8px 0;font-size:16px;color:#666}.it-card button[data-copy-it]{border:0;background:none;padding:0;cursor:pointer}.it-card button img{width:20px}.it-photo{position:relative;background:#eef0f3;border-radius:12px;display:grid;place-items:center}.it-photo svg{width:100%}.it-photo button{position:absolute;bottom:12px;right:12px;border:0;background:white;border-radius:50%;font-size:24px;width:44px;height:44px}.it-tag{display:inline-block;background:#00a4ef;color:white;border-radius:6px;padding:6px 10px}.it-actions{display:flex;gap:4px;margin-top:10px;flex-wrap:wrap}.it-actions button:hover{background:#222;color:white}.it-actions button:last-child{border-color:#c90032;color:#c90032}.it-actions button:last-child:hover{background:#ce7889;border-color:#ce7889;color:white;font-weight:600}.it-next{align-self:center;border:0;border-radius:24px;background:#efdafa;color:#a832ff;padding:14px 24px;margin-top:12px}.it-detail{width:min(1090px,90vw);border:0;border-radius:20px;padding:24px;display:grid;grid-template-columns:1fr 1fr;gap:24px}.it-detail::backdrop{background:#0008}.it-detail>button{position:absolute;right:16px;top:16px;border:0;background:none;font-size:24px}.it-detail svg{width:100%}.it-detail>section{display:flex;flex-direction:column;min-width:0}.it-detail-site{margin:auto -24px -24px 0;padding:24px 16px;text-align:center;border-top:1px solid #f0f0f2;font-size:18px;font-weight:600;color:#222;background:#fff}.it-final{background:white;padding:16px}.it-final>div{padding:8px}.it-grid h2{text-align:left;margin:0;font-size:24px}@media(max-width:800px){#wb-home .it-grid{grid-template-columns:1fr;height:auto}.it-list{max-height:55vh}}

.it-detail{box-sizing:border-box;width:min(1090px,calc(100vw - 48px));height:min(740px,calc(100vh - 64px));max-width:none;max-height:none;padding:0;gap:0;grid-template-columns:1fr 1fr;overflow:hidden;text-align:left;color:#242424;font-family:inherit}
.it-detail:not([open]){display:none}.it-detail>button[data-close]{z-index:3;top:16px;right:18px;font-size:22px;line-height:24px;cursor:pointer;color:#222}
.it-detail-photo{position:relative;background:#eef0f3;display:grid;place-items:center;min-width:0;overflow:hidden}.it-detail-photo svg{width:100%;height:100%;max-height:100%;object-fit:contain}
.it-detail-return{position:absolute;top:12px;left:12px;background:#159657;color:white;border-radius:4px;width:32px;height:32px;display:grid;place-items:center;font-size:25px}.it-detail-return.no-return{background:#c90032}.it-detail-count{position:absolute;bottom:24px;left:24px;border-radius:28px;background:white;padding:12px 24px;font-size:18px}
.it-detail>section{min-width:0;min-height:0;display:flex;flex-direction:column}.it-detail-body{padding:32px 40px;overflow:auto;flex:1;font-size:18px;line-height:1.5}.it-detail-status{display:inline-block;background:#ce0030;color:white;border-radius:4px;padding:3px 10px;font-size:18px;font-weight:600;margin-bottom:12px}.it-detail-body p{margin:12px 0 22px}.it-detail-body label{color:#70707c}.it-detail-body h2{font-size:20px;line-height:28px;font-weight:400;text-align:left;margin:24px 0}.it-detail-price{font-size:30px;color:#a832ff;margin:20px 0}.it-detail-price del{font-size:18px;color:#70707c;font-weight:600}.it-detail-copy{border:0;background:transparent;padding:0;vertical-align:middle;cursor:pointer}.it-detail-copy img{width:20px;height:20px}.it-detail-copy:hover img{filter:invert(29%) sepia(95%) saturate(3500%) hue-rotate(260deg)}.it-detail-site{margin:0;padding:24px 12px;box-shadow:0 -4px 16px #00000006;text-align:center;font-size:18px;font-weight:600;border-top:1px solid #f5f5f5}
@media(max-width:700px){.it-detail{grid-template-columns:1fr;height:auto;max-height:90vh;overflow:auto}.it-detail-photo{height:240px}.it-detail-body{padding:24px}.it-detail-site{font-size:15px}}

#wb-home .customer-training:has(.it-grid),#wb-home .customer-training:has(.it-grid)>[data-order]{box-sizing:border-box;width:100%;max-width:100%;min-width:0;margin:0;padding:0;text-align:left;display:block}
#wb-home .handover-training .it-grid>section:last-child{padding-bottom:80px}
#wb-home .customer-training[hidden],#wb-home .customer-training>[data-order][hidden]{display:none!important}
#wb-home .it-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;width:100%;max-width:100%;box-sizing:border-box;height:calc(100vh - 90px)}
#wb-home .it-grid>section{box-sizing:border-box;width:100%;max-width:100%;min-width:0;align-items:stretch;text-align:left;padding:16px;gap:0}
#wb-home .it-grid .it-heading,#wb-home .it-grid h2,#wb-home .it-grid .it-info,#wb-home .it-grid .it-notice,#wb-home .it-grid .it-unpaid,#wb-home .it-grid .it-cell,#wb-home .it-grid .it-card,#wb-home .it-grid .it-card p{text-align:left!important}
#wb-home .it-grid .it-heading{font-size:24px;line-height:32px;margin:6px 0 12px;font-weight:400}
#wb-home .it-grid .it-info,#wb-home .it-grid .it-notice{position:relative;padding:9px 16px 9px 47px;line-height:24px;margin:0 0 12px;font-size:17px}
#wb-home .it-grid .it-info p,#wb-home .it-grid .it-notice p{margin:4px 0 0;text-align:left}
.it-info-icon{position:absolute;left:17px;top:11px;width:19px;height:19px;border:1.5px solid #2c80f5;border-radius:50%;color:#2c80f5;font-style:normal;text-align:center;line-height:17px;font-size:14px}
#wb-home .it-grid .it-notice:before{content:'✓';position:absolute;left:17px;top:11px;color:#159657;border:1px solid currentColor;border-radius:50%;width:18px;height:18px;text-align:center;line-height:17px}
#wb-home .it-grid .it-notice.error:before{content:'!';color:#c90032}
#wb-home .it-grid .it-cell{display:flex;align-items:baseline;justify-content:flex-start;gap:6px;height:128px;box-sizing:border-box;padding:12px;margin:0 0 24px;font-size:20px;flex:none}
#wb-home .it-grid .it-cell strong{font-size:100px;line-height:1;font-weight:600}
#wb-home .it-grid .it-unpaid{margin:24px 0 20px;padding:14px 16px;font-size:17px}
#wb-home .it-grid .it-tabs{display:flex;justify-content:flex-start;gap:8px;margin:0 0 30px}
#wb-home .it-grid .it-tabs button{height:44px;padding:0 16px;border:1px solid #222;border-radius:12px;font-size:17px;background:white;color:#222}
#wb-home .it-grid .it-tabs button.selected{background:#edd7fa;color:#a832ff;border-color:transparent}
#wb-home .it-grid .it-list{flex:1;min-height:0;overflow:auto;scrollbar-width:thin;scrollbar-color:#888 transparent}
#wb-home .it-grid .it-card{display:grid;grid-template-columns:minmax(0,35%) minmax(0,1fr);gap:32px;padding:0 12px 0 0;margin:0 0 12px;background:#fafafa;border-radius:12px;min-height:0;align-items:start;box-sizing:border-box;width:100%}
#wb-home .it-grid .it-card>div:nth-child(2){min-width:0;padding:12px 0;text-align:left;display:block}
#wb-home .it-grid .it-card strong{font-size:clamp(20px,2.1vw,32px);line-height:1.2;font-weight:600;white-space:nowrap}
#wb-home .it-grid .it-card p{font-size:16px;line-height:20px;margin:7px 0;color:#70707c;overflow-wrap:anywhere}
#wb-home .it-grid .it-photo{width:100%;aspect-ratio:3/4;min-height:0;background:#eef0f3;overflow:hidden}
#wb-home .it-grid .it-photo svg{width:100%;height:auto}
#wb-home .it-grid .it-photo button{display:grid;place-items:center;right:12px;bottom:12px;width:44px;height:44px;padding:0}
.it-zoom{position:relative;width:18px;height:18px;border:1.5px solid #444;border-radius:50%;display:block}.it-zoom:before{content:'+';position:absolute;inset:0;font-size:17px;line-height:16px;text-align:center}.it-zoom:after{content:'';position:absolute;width:8px;height:1.5px;background:#444;right:-5px;bottom:-3px;transform:rotate(45deg)}
#wb-home .it-grid .it-tag{font-size:17px;padding:5px 9px;line-height:24px}
#wb-home .it-grid .it-actions{justify-content:flex-start;gap:4px;margin-top:10px}
#wb-home .it-grid .it-actions button{height:44px;padding:0 18px;font-size:15px;white-space:nowrap}
#wb-home .it-grid .it-actions button[data-missing]{color:#c90032;border-color:#c90032}
#wb-home .it-grid .it-actions button[data-missing]:hover{color:white;background:#ce7889;border-color:#ce7889}
#wb-home .it-grid .it-actions button[data-skip]:hover{color:white;background:#222}
#wb-home .it-grid .it-next{align-self:center;flex:none;margin:20px auto 4px;background:#edd7fa;color:#a832ff;border:0;border-radius:24px;font-size:15px;padding:13px 24px}
#wb-home .it-grid .it-qr-area{height:100%;min-height:245px;display:grid;place-items:center}
#wb-home .it-grid .it-qr-area .rw-prep-qr{width:225px;height:240px;margin:0;background:none;position:relative;border:0}
#wb-home .it-grid .it-qr-area .rw-prep-qr:before{content:'';position:absolute;inset:0;background:linear-gradient(#efdafa,#efdafa) top left/28px 4px no-repeat,linear-gradient(#efdafa,#efdafa) top left/4px 28px no-repeat,linear-gradient(#efdafa,#efdafa) top right/28px 4px no-repeat,linear-gradient(#efdafa,#efdafa) top right/4px 28px no-repeat,linear-gradient(#efdafa,#efdafa) bottom left/28px 4px no-repeat,linear-gradient(#efdafa,#efdafa) bottom left/4px 28px no-repeat,linear-gradient(#efdafa,#efdafa) bottom right/28px 4px no-repeat,linear-gradient(#efdafa,#efdafa) bottom right/4px 28px no-repeat}
#wb-home .it-grid .it-qr-area img{width:160px;height:160px;filter:brightness(0)}
#wb-home .it-grid .it-qr-area span{width:188px;top:40px;height:4px;opacity:.65;animation:rwPrepScan 2s ease-in-out infinite alternate}
@media(max-width:800px){#wb-home .it-grid{grid-template-columns:1fr;height:auto}#wb-home .it-grid .it-card{gap:12px}#wb-home .it-grid .it-list{max-height:55vh}}
`;document.head.append(itStyle);
  function scanCourierLesson(code) {
    if (!clientForCode(code)?.courier) return;
    courierLessonStep = 'scan';
    identify(code);
  }

  function scanCustomerLesson() {
    customerLessonScanning = true;
    identify('WB-TRAINING-2486');
  }

  function renderTrainingReference() {
    const launcher = document.querySelector('#launcher');
    const feedback = launcher.querySelector('.launcher-feedback');
    if (!feedback) return;
    let feedbackTimer;

    function feedbackMessage(message) {
      feedback.textContent = message;
      feedback.hidden = false;
      clearTimeout(feedbackTimer);
      feedbackTimer = setTimeout(() => { feedback.hidden = true; }, 2500);
    }

    function icon(src) {
      const image = document.createElement('img');
      image.src = src;
      image.alt = '';
      return image;
    }

    function addRow(list, { name, detail, code, image, productIndex }) {
      const row = document.createElement('li');
      const thumbnail = document.createElement('span');
      thumbnail.className = 'launcher-row-icon';
      if (productIndex === undefined) {
        thumbnail.append(icon(image));
      } else {
        const photo = document.createElement('span');
        photo.className = 'launcher-product-image';
        photo.style.backgroundPosition =
          (productIndex % 3 * 50) + '% ' + (Math.floor(productIndex / 3) * 50) + '%';
        thumbnail.append(photo);
      }
      const label = document.createElement('span');
      label.className = 'launcher-row-label';
      label.textContent = name;
      if (detail) {
        const sublabel = document.createElement('small');
        sublabel.textContent = detail;
        label.append(sublabel);
      }
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'launcher-code';
      copy.append(document.createTextNode(code), icon('copy.svg'));
      copy.setAttribute('aria-label', 'Скопировать код ' + code);
      copy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(code);
          feedbackMessage('Код скопирован');
        } catch {
          feedbackMessage('Не удалось скопировать код');
        }
      });
      row.append(thumbnail, label, copy);
      launcher.querySelector('[data-training-list="' + list + '"]').append(row);
    }

    issueCatalog.forEach(({ name, shk }, productIndex) => {
      addRow('products', { name, code: shk, productIndex });
    });
    catalog.slice(issueCatalog.length).forEach(({ name, shk }) => {
      addRow('history', { name, code: shk, image: 'returns.svg' });
    });
    for (const { phone, qr, cell, star, courier } of customers) {
      addRow(courier ? 'couriers' : 'clients', {
        name: courier ? 'Учебный курьер' : 'Клиент ' + phone,
        detail: 'Ячейка ' + cell + (star ? ' · со звездой' : ''),
        code: qr,
        image: courier ? 'courier-backpack.svg' : 'user.svg',
      });
    }
    addRow('boxes', { name: 'Учебная коробка', detail: 'Свободная приёмка', code: 'TRBX1000', image: 'box.svg' });
    addRow('boxes', { name: 'Учебная коробка', detail: 'Приёмка товара без ШК', code: '123456789', image: 'box.svg' });
    boxes.slice(0, 3).forEach(({ id, kind }) => {
      addRow('boxes', { name: kind, detail: 'Возврат', code: id, image: 'returns.svg' });
    });
    boxes.slice(3).forEach(({ id, kind }) => {
      addRow('boxHistory', { name: kind, detail: 'Возврат', code: id, image: 'returns.svg' });
    });
  }

  renderTrainingReference();

  return { scanContext, scanCourierLesson, scanCustomerLesson };
})();
