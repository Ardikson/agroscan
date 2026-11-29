/* =========================================================
   AgroScan — регистрация, вход и хранение данных
   ВАЖНО: это демо-версия. Пользователи хранятся в браузере
   (в памяти). Для настоящего продукта эти функции нужно
   заменить на запросы к серверу (например, FastAPI + Neon).
   ========================================================= */

// Версия для предпросмотра: данные хранятся только в памяти страницы
const Store = (() => {
  const mem = {};
  return {
    get(k, d = null) { return k in mem ? JSON.parse(mem[k]) : d; },
    set(k, v) { mem[k] = JSON.stringify(v); },
    del(k) { delete mem[k]; }
  };
})();

// Хэш пароля (SHA-256). Пароль в открытом виде не сохраняем.
async function hashPassword(pass) {
  try {
    const data = new TextEncoder().encode('agroscan:' + pass);
    const buf = await crypto.subtle.digest('SHA-256', data);
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  } catch (e) {
    // запасной простой хэш, если crypto.subtle недоступен
    let h = 0; for (const c of 'agroscan:' + pass) h = (h * 31 + c.charCodeAt(0)) | 0;
    return 'x' + h;
  }
}

const Auth = {
  users() { return Store.get('agro_users', {}); },
  current() {
    const email = Store.get('agro_session');
    return email ? this.users()[email] || null : null;
  },
  async register({ name, email, password, farm }) {
    email = email.trim().toLowerCase();
    if (!name || name.trim().length < 2) throw new Error('Введите имя (минимум 2 символа)');
    if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('Неверный формат email');
    if (password.length < 6) throw new Error('Пароль — минимум 6 символов');
    const users = this.users();
    if (users[email]) throw new Error('Такой email уже зарегистрирован');
    users[email] = {
      name: name.trim(), email, farm: (farm || '').trim(),
      pass: await hashPassword(password),
      plan: 'farmer',            // тариф по умолчанию
      flightsUsed: 0,            // сколько вылетов дрона уже использовано
      fields: [], analyses: [], created: Date.now()
    };
    Store.set('agro_users', users);
    Store.set('agro_session', email);
    return users[email];
  },
  async login({ email, password }) {
    email = email.trim().toLowerCase();
    const u = this.users()[email];
    if (!u || u.pass !== await hashPassword(password)) throw new Error('Неверный email или пароль');
    Store.set('agro_session', email);
    return u;
  },
  save(user) {
    const users = this.users(); users[user.email] = user; Store.set('agro_users', users);
  },
  logout() { Store.del('agro_session'); }
};

// Тарифы (используются и на главной, и в кабинете)
const PLANS = {
  start:   { name: 'Старт',       month: 19000,  flights: 2,  area: 'до 50 га' },
  farmer:  { name: 'Фермер',      month: 49000,  flights: 6,  area: 'до 300 га' },
  agro:    { name: 'Агрохолдинг', month: 149000, flights: 20, area: 'до 2 000 га' }
};
const fmt = n => Math.round(n).toLocaleString('ru-RU');

/* ---------- Модальное окно входа/регистрации ---------- */
function initAuthModal({ onSuccess } = {}) {
  const modal = document.getElementById('authModal');
  if (!modal) return;
  const tabs = modal.querySelectorAll('.tabs button');
  const formLogin = modal.querySelector('#formLogin');
  const formReg = modal.querySelector('#formReg');

  const show = mode => {
    modal.classList.add('open');
    tabs.forEach(t => t.classList.toggle('active', t.dataset.mode === mode));
    formLogin.hidden = mode !== 'login';
    formReg.hidden = mode !== 'reg';
    (mode === 'login' ? formLogin : formReg).querySelector('input').focus();
  };
  const hide = () => modal.classList.remove('open');

  document.querySelectorAll('[data-auth]').forEach(b => b.addEventListener('click', e => {
    e.preventDefault();
    if (Auth.current()) { location.href = 'cabinet.html'; return; }
    show(b.dataset.auth);
  }));
  tabs.forEach(t => t.addEventListener('click', () => show(t.dataset.mode)));
  modal.querySelector('.modal__close').addEventListener('click', hide);
  modal.addEventListener('click', e => { if (e.target === modal) hide(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });

  const handle = (form, fn) => form.addEventListener('submit', async e => {
    e.preventDefault();
    const msg = form.querySelector('.form-msg');
    const data = Object.fromEntries(new FormData(form));
    try {
      await fn(data);
      msg.className = 'form-msg ok'; msg.textContent = 'Готово! Открываем кабинет…';
      setTimeout(() => (onSuccess ? onSuccess() : (location.href = 'cabinet.html')), 600);
    } catch (err) { msg.className = 'form-msg err'; msg.textContent = err.message; }
  });
  handle(formLogin, d => Auth.login(d));
  handle(formReg, d => Auth.register(d));

  // Если пользователь уже вошёл — меняем текст кнопки
  const u = Auth.current();
  if (u) document.querySelectorAll('[data-auth="login"]').forEach(b => (b.textContent = 'Кабинет'));
}
