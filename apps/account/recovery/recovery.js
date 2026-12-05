'use strict';

const element = id => document.getElementById(id);
const fragment = location.hash.slice(1);
const link = /^(confirm|reset)=([a-f0-9]{64})$/.exec(fragment);
if (fragment && !link) history.replaceState(null, '', location.pathname);

const mode = link?.[1] || 'request';
const form = element(mode);
const status = element('status');
if (fragment && !link) status.textContent = 'Ссылка недействительна. Можно запросить новое письмо.';
if (mode === 'confirm') element('heading').textContent = 'Подтверждение почты';
if (mode === 'reset') element('heading').textContent = 'Новый пароль';
form.hidden = false;

form.addEventListener('submit', async event => {
  event.preventDefault();
  const button = form.querySelector('button');
  const fields = mode === 'request' ? { login: element('login').value } : { token: link[2] };
  if (mode === 'reset') {
    fields.password = element('password').value;
    if (fields.password !== element('repeat').value) {
      status.textContent = 'Пароли не совпадают.';
      return;
    }
  }

  status.textContent = '';
  button.disabled = true;
  try {
    const { message } = await window.EdPVZAccount.recovery(mode, fields);
    status.textContent = message;
    form.reset();
    if (link) {
      history.replaceState(null, '', location.pathname);
      form.hidden = true;
    }
  } catch (error) {
    status.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
