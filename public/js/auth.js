'use strict';

const Auth = {
  mode: 'login',
  role: 'teacher',

  show(mode = 'login') {
    this.mode = mode;
    this.role = 'teacher';
    this.render();
  },

  render() {
    const app = document.getElementById('app');
    if (!app) return;
    app.innerHTML = `
      <div class="auth-page">
        <section class="auth-hero">
          <div class="auth-hero__blob auth-hero__blob--1" aria-hidden="true"></div>
          <div class="auth-hero__blob auth-hero__blob--2" aria-hidden="true"></div>
          <div class="brand brand--light">
            <span class="brand-mark">Д</span>
            <span class="brand-word">ДЗЮДО<span class="brand-sub">школа единоборств</span></span>
          </div>
          <div class="auth-hero__body">
            <div class="eyebrow eyebrow--light">Прототип платформы · видео-нормативы</div>
            <h1 class="display">ДИСЦИПЛИНА<br>КАЖДЫЙ<br>ДЕНЬ<span class="display-dot">.</span></h1>
            <p class="auth-hero__lead">Учитель даёт норму, ученик снимает выполнение, команда растёт в рейтинге.</p>
            <ul class="auth-features">
              <li>${UI.icon('video')} <span>Видео-сдача подтягиваний, приседаний, бега и своих упражнений учителя</span></li>
              <li>${UI.icon('star')} <span>Баллы за оценки учителя и серии дней</span></li>
              <li>${UI.icon('gift')} <span>Магазин подарков, которые можно купить за баллы</span></li>
            </ul>
          </div>
          <div class="auth-hero__footer">
            <div class="hero-stat"><strong>∞</strong><span>упражнений</span></div>
            <div class="hero-stat"><strong>1</strong><span>норма в день</span></div>
            <div class="hero-stat"><strong>∞</strong><span>дисциплины</span></div>
          </div>
          <div class="auth-hero__ring" aria-hidden="true"></div>
        </section>
        <section class="auth-panel">
          <div class="auth-panel__top">
            <button class="theme-toggle theme-toggle--auth" type="button" data-action="theme-toggle" data-theme-toggle></button>
          </div>
          <div class="auth-card">
            <div class="tabs">
              <button class="tab ${this.mode === 'login' ? 'is-active' : ''}" data-action="auth-tab" data-mode="login">Вход</button>
              <button class="tab ${this.mode === 'register' ? 'is-active' : ''}" data-action="auth-tab" data-mode="register">Регистрация</button>
            </div>
            ${this.mode === 'login' ? this.loginForm() : this.registerForm()}
            <p class="auth-footnote">${UI.icon('shield')} <span>Данные прототипа хранятся в локальной базе SQLite на этом компьютере.</span></p>
          </div>
        </section>
      </div>`;
    UI.Theme.sync();
  },

  loginForm() {
    return `
      <div class="auth-form-head">
        <h2>С возвращением</h2>
        <p class="muted">Войдите, чтобы продолжить тренировки.</p>
      </div>
      <form class="stack" data-form="login">
        <label class="field">
          <span>Email</span>
          <input class="input" type="email" name="email" required autocomplete="username" placeholder="you@dzido.ru">
        </label>
        <label class="field">
          <span>Пароль</span>
          <input class="input" type="password" name="password" required minlength="6" autocomplete="current-password" placeholder="••••••">
        </label>
        <button class="btn btn--accent btn--block btn--lg" type="submit">Войти ${UI.icon('arrow')}</button>
      </form>
      <div class="demo-card">
        <div class="eyebrow">Демо-доступ</div>
        <div class="demo-buttons">
          <button class="btn btn--soft btn--sm" data-action="demo-login" data-email="coach@dzido.ru" data-password="demo1234">${UI.icon('user')} Тренер</button>
          <button class="btn btn--soft btn--sm" data-action="demo-login" data-email="mark@dzido.ru" data-password="demo1234">${UI.icon('users')} Ученик</button>
        </div>
        <p class="tiny muted">coach@dzido.ru / mark@dzido.ru · пароль demo1234</p>
      </div>
      <p class="auth-switch">Нет аккаунта? <button class="link-btn" data-action="auth-tab" data-mode="register">Зарегистрироваться</button></p>`;
  },

  registerForm() {
    const teacher = this.role === 'teacher';
    const inviteHint = state.meta && state.meta.teacherInviteCode
      ? `Демо-код школы: <code>${escHtml(state.meta.teacherInviteCode)}</code>` : '';
    return `
      <div class="auth-form-head">
        <h2>Создать аккаунт</h2>
        <p class="muted">${teacher ? 'Аккаунт учителя подтверждается кодом школы.' : 'Ученик вступает в команду по коду учителя и указывает рост и вес.'}</p>
        ${teacher ? '<p class="muted small">После регистрации можно создавать другие команды и менять их коды в разделе «Команды».</p>' : ''}
      </div>
      <div class="segmented" role="tablist" aria-label="Роль">
        <button class="${teacher ? 'is-active' : ''}" data-action="auth-role" data-role="teacher">${UI.icon('user')} Учитель</button>
        <button class="${!teacher ? 'is-active' : ''}" data-action="auth-role" data-role="student">${UI.icon('users')} Ученик</button>
      </div>
      <form class="stack" data-form="register">
        <label class="field">
          <span>Имя и фамилия</span>
          <input class="input" name="name" required minlength="2" maxlength="80" placeholder="Иван Носов" autocomplete="name">
        </label>
        <label class="field">
          <span>Email</span>
          <input class="input" type="email" name="email" required autocomplete="username" placeholder="you@dzido.ru">
        </label>
        <label class="field">
          <span>Пароль</span>
          <input class="input" type="password" name="password" required minlength="6" autocomplete="new-password" placeholder="Минимум 6 символов">
        </label>
        ${teacher ? `
          <label class="field">
            <span>Название команды</span>
            <input class="input" name="teamName" required minlength="2" maxlength="80" placeholder="Например, ДЗЮДО · команда Носова">
          </label>
          <label class="field">
            <span>Код приглашения школы</span>
            <input class="input" name="inviteCode" required placeholder="DZIDO-XXXX" autocomplete="off">
            <span class="field-hint">${inviteHint || 'Код выдаёт администрация школы.'}</span>
          </label>` : `
          <div class="field-pair">
            <label class="field">
              <span>Рост, см</span>
              <input class="input" type="number" name="heightCm" required min="50" max="250" step="1" inputmode="numeric" placeholder="170">
            </label>
            <label class="field">
              <span>Вес, кг</span>
              <input class="input" type="number" name="weightKg" required min="20" max="300" step="0.1" inputmode="decimal" placeholder="60">
            </label>
          </div>
          <label class="field">
            <span>Код команды</span>
            <input class="input" name="teamCode" required placeholder="DZIDO-XXXX" autocomplete="off">
            <span class="field-hint">Код команды можно получить у своего учителя.</span>
          </label>`}
        <button class="btn btn--accent btn--block btn--lg" type="submit">${teacher ? 'Зарегистрировать учителя' : 'Вступить в команду'} ${UI.icon('arrow')}</button>
      </form>
      <p class="auth-switch">Уже есть аккаунт? <button class="link-btn" data-action="auth-tab" data-mode="login">Войти</button></p>`;
  },

  async handleAction(action, el) {
    if (action === 'auth-tab') {
      this.mode = el.dataset.mode;
      this.render();
    } else if (action === 'auth-role') {
      this.role = el.dataset.role;
      this.render();
    } else if (action === 'demo-login') {
      await this.demoLogin(el.dataset.email, el.dataset.password);
    }
  },

  async demoLogin(email, password) {
    try {
      const { user } = await API.login({ email, password });
      state.user = user;
      UI.toast(`Здравствуйте, ${user.name}!`, 'success');
      await navigate(defaultRoute());
    } catch (err) {
      UI.toast(err.message, 'error');
    }
  },

  async handleSubmit(form) {
    const kind = form.dataset.form;
    const fd = new FormData(form);
    const btn = form.querySelector('button[type="submit"]');
    setBusy(btn, true);
    try {
      let user;
      if (kind === 'login') {
        ({ user } = await API.login({ email: fd.get('email'), password: fd.get('password') }));
      } else if (this.role === 'teacher') {
        ({ user } = await API.registerTeacher({
          name: fd.get('name'),
          email: fd.get('email'),
          password: fd.get('password'),
          teamName: fd.get('teamName'),
          inviteCode: fd.get('inviteCode'),
        }));
      } else {
        ({ user } = await API.registerStudent({
          name: fd.get('name'),
          email: fd.get('email'),
          password: fd.get('password'),
          heightCm: fd.get('heightCm'),
          weightKg: fd.get('weightKg'),
          teamCode: fd.get('teamCode'),
        }));
      }
      state.user = user;
      UI.toast(`Добро пожаловать, ${user.name}!`, 'success');
      await navigate(defaultRoute());
    } catch (err) {
      UI.toast(err.message, 'error');
    } finally {
      setBusy(btn, false);
    }
  },
};
