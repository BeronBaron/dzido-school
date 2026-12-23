'use strict';

const state = {
  user: null,
  route: null,
  meta: null,
  taskDate: null,
  teamId: null,
  pendingCount: 0,
  shopPending: 0,
};

function defaultRoute() {
  return state.user && state.user.role === 'teacher' ? 'dashboard' : 'today';
}

async function navigate(route) {
  state.route = route;
  await renderRoute();
}

async function renderRoute() {
  const app = document.getElementById('app');
  if (!state.user) {
    Auth.show('login');
    return;
  }
  const isTeacher = state.user.role === 'teacher';
  const views = isTeacher ? Teacher.views : Student.views;
  const fallback = isTeacher ? 'dashboard' : 'today';
  if (!views[state.route]) state.route = fallback;

  app.innerHTML = UI.shell({ content: UI.skeleton(), role: state.user.role, active: state.route });
  UI.Theme.sync();

  try {
    if (isTeacher) {
      const badges = await API.teacherBadges().catch(() => null);
      if (badges) {
        state.pendingCount = badges.pendingCount;
        state.shopPending = badges.shopPending;
      }
    }
    const content = await views[state.route]();
    app.innerHTML = UI.shell({ content, role: state.user.role, active: state.route });
    UI.Theme.sync();
    window.scrollTo(0, 0);
    UI.animateCounts(document.getElementById('page') || app);
  } catch (err) {
    if (err.status === 401) {
      state.user = null;
      Auth.show('login');
      return;
    }
    UI.toast(err.message, 'error');
    app.innerHTML = UI.shell({
      content: UI.emptyState('Не удалось загрузить данные', err.message, 'alert'),
      role: state.user.role,
      active: state.route,
    });
    UI.Theme.sync();
  }
}

async function logout() {
  try {
    await API.logout();
  } catch (err) {
    // сессия могла уже истечь — просто выходим из интерфейса
  }
  state.user = null;
  state.route = null;
  state.pendingCount = 0;
  state.shopPending = 0;
  state.taskDate = null;
  state.teamId = null;
  Auth.show('login');
}

function openVideoModal(id) {
  UI.openModal(`
    <div class="modal-head">
      <div>
        <div class="eyebrow">Видео сдачи</div>
        <h2>Просмотр выполнения</h2>
      </div>
      <button class="icon-btn" data-action="modal-close-btn" aria-label="Закрыть">${UI.icon('x')}</button>
    </div>
    <div class="video-box video-box--modal">
      <video src="/api/submissions/${id}/video" controls autoplay playsinline></video>
    </div>
    <p class="muted small">Видео доступно только вам и вашему учителю.</p>
  `, { wide: true });
}

function handleActionError(err) {
  if (err && err.status === 401) {
    state.user = null;
    Auth.show('login');
    return;
  }
  UI.toast((err && err.message) || 'Что-то пошло не так', 'error');
}

// ---------------------------------------------------------------------------
// Делегирование событий
// ---------------------------------------------------------------------------

document.addEventListener('click', async (event) => {
  const nav = event.target.closest('[data-nav]');
  if (nav) {
    event.preventDefault();
    await navigate(nav.dataset.nav);
    return;
  }

  const el = event.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;

  try {
    if (action === 'logout') {
      await logout();
      return;
    }
    if (action === 'theme-toggle') {
      UI.Theme.toggle();
      return;
    }
    if (action === 'modal-backdrop') {
      if (event.target === el) UI.cancelConfirm();
      return;
    }
    if (action === 'modal-close-btn') {
      UI.cancelConfirm();
      return;
    }
    if (action === 'copy') {
      await UI.copyText(el.dataset.copy || '');
      const original = el.innerHTML;
      if (el.classList.contains('code-pill') || el.classList.contains('chip-btn')) {
        el.classList.add('is-copied');
        setTimeout(() => el.classList.remove('is-copied'), 900);
      }
      return;
    }
    if (action === 'open-video') {
      openVideoModal(Number(el.dataset.id));
      return;
    }
    if (!state.user) {
      await Auth.handleAction(action, el);
    } else if (state.user.role === 'teacher') {
      await Teacher.handleAction(action, el);
    } else {
      await Student.handleAction(action, el);
    }
  } catch (err) {
    handleActionError(err);
  }
});

document.addEventListener('submit', async (event) => {
  const form = event.target.closest('form[data-form]');
  if (!form) return;
  event.preventDefault();
  try {
    if (!state.user) {
      await Auth.handleSubmit(form);
    } else if (state.user.role === 'teacher') {
      await Teacher.handleSubmit(form);
    } else {
      await Student.handleSubmit(form);
    }
  } catch (err) {
    handleActionError(err);
  }
});

document.addEventListener('change', async (event) => {
  const el = event.target;
  if (el.matches('input[type="file"][data-ref-input]') && state.user && state.user.role === 'teacher') {
    Teacher.onRefFileChange(el);
    return;
  }
  if (el.matches('[data-custom-mode]') && state.user && state.user.role === 'teacher') {
    const row = el.closest('[data-custom-row]');
    const ref = row ? row.querySelector('[data-custom-ref]') : null;
    if (ref) ref.classList.toggle('hidden', el.value === 'off');
    return;
  }
  if (el.matches('input[type="file"][name="video"]') && state.user && state.user.role === 'student') {
    Student.previewVideo(el);
    return;
  }
  if (el.dataset.changeAction === 'task-date') {
    state.taskDate = el.value;
    await navigate('task');
  }
});

document.addEventListener('input', (event) => {
  const el = event.target;
  if (el.matches('[name="score"]')) {
    const card = el.closest('[data-review-id]');
    if (!card) return;
    const message = UI.scoreError(el.value);
    const box = card.querySelector('[data-score-error]');
    if (box) {
      box.textContent = message;
      box.classList.toggle('hidden', !message);
    }
    el.classList.toggle('is-invalid', Boolean(message));
    const approve = card.querySelector('[data-decision="approved"]');
    if (approve) approve.disabled = Boolean(message);
    return;
  }
  if (el.matches('[data-review-result]')) {
    const card = el.closest('[data-review-id]');
    if (!card) return;
    const box = card.querySelector('[data-result-error]');
    if (box) {
      box.textContent = '';
      box.classList.add('hidden');
    }
    el.classList.remove('is-invalid');
    return;
  }
  if (el.matches('form[data-form="upload"] [name="resultValue"]') && el.dataset.aiFilled === '1') {
    // Ученик сам исправил подставленное ИИ число — снимаем подсветку
    // «заполнено ИИ», чтобы было видно, что итог теперь ручной.
    delete el.dataset.aiFilled;
    el.classList.remove('is-ai-filled');
    return;
  }
  if (!el.matches('[data-filter]')) return;
  const query = el.value.trim().toLowerCase();
  document.querySelectorAll('.team-row').forEach((row) => {
    row.classList.toggle('hidden', query !== '' && !(row.dataset.name || '').includes(query));
  });
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') UI.cancelConfirm();
});

// ---------------------------------------------------------------------------
// Запуск
// ---------------------------------------------------------------------------

async function boot() {
  UI.Theme.sync();
  if (window.matchMedia) {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onSystemTheme = () => { if (!UI.Theme.stored()) UI.Theme.sync(); };
    if (media.addEventListener) media.addEventListener('change', onSystemTheme);
  }
  try {
    state.meta = await API.meta();
  } catch (err) {
    state.meta = null;
  }
  try {
    const { user } = await API.me();
    state.user = user;
  } catch (err) {
    state.user = null;
  }
  if (state.user) {
    await navigate(defaultRoute());
  } else {
    Auth.show('login');
  }
}

boot();
