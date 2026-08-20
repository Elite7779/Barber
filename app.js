/* ============================================================
   БАРБЕРШОП — ПРИЛОЖЕНИЕ
   Полная логика: расписание, клиенты, записи, уведомления, отчёты
   ============================================================ */

'use strict';

// ============================================================
// КОНСТАНТЫ
// ============================================================
const STORAGE_KEY  = 'barbershop_v2';
const WORK_START   = 8;   // 08:00
const WORK_END     = 24;  // до 24:00 (последний слот 23:00)
const REMINDER_MIN = 60;  // за сколько минут напоминать

const DAY_NAMES_SHORT = ['ВС','ПН','ВТ','СР','ЧТ','ПТ','СБ'];
const DAY_NAMES_FULL  = ['воскресенье','понедельник','вторник','среда','четверг','пятница','суббота'];
const MONTHS_GEN      = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
const MONTHS_SHORT    = ['янв','фев','мар','апр','май','июн','июл','авг','сен','окт','ноя','дек'];

// ============================================================
// СОСТОЯНИЕ
// ============================================================
let state = {
  clients:      [],  // [{id, name, phone, createdAt}]
  appointments: [],  // [{id, clientId, date, hour, status, price, notified, createdAt}]
  settings: {
    pricePerHaircut: 50000,
    shopName: 'Барбершоп',
  },
  currentWeekStart: getMonday(new Date()),
  reportDate:       new Date(),
};

// Временный контекст для модалей
let ctx = {
  bookingSlot:  null,  // {date, hour} при открытии окна записи
  editingClient: null, // id клиента при редактировании
  viewingAppt:   null, // id записи при просмотре
};

// ============================================================
// УТИЛИТЫ
// ============================================================

function getMonday(date) {
  const d = new Date(date);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  d.setDate(diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function formatDate(date) {
  // YYYY-MM-DD
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseDate(str) {
  // "YYYY-MM-DD" → Date (local midnight)
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

function formatTime(hour) {
  return `${String(hour).padStart(2, '0')}:00`;
}

function formatMonthDay(date) {
  return `${date.getDate()} ${MONTHS_SHORT[date.getMonth()]}`;
}

function getWeekDays(weekStart) {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + i);
    return d;
  });
}

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function getInitials(name) {
  return name.trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
}

function sameDate(a, b) {
  return a.getFullYear() === b.getFullYear()
      && a.getMonth()    === b.getMonth()
      && a.getDate()     === b.getDate();
}

function isToday(date) {
  return sameDate(date, new Date());
}

// ============================================================
// ХРАНИЛИЩЕ
// ============================================================

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      clients:      state.clients,
      appointments: state.appointments,
      settings:     state.settings,
    }));
  } catch (e) {
    console.warn('localStorage недоступен:', e);
  }
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    state.clients      = data.clients      || [];
    state.appointments = data.appointments || [];
    state.settings     = { ...state.settings, ...(data.settings || {}) };
  } catch (e) {
    console.warn('Ошибка загрузки данных:', e);
  }
}

// ============================================================
// НАВИГАЦИЯ
// ============================================================

let currentPage = 'schedule';

function showPage(page) {
  currentPage = page;

  document.querySelectorAll('.page').forEach(p => p.classList.add('hidden'));
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));

  document.getElementById(`page-${page}`).classList.remove('hidden');
  document.getElementById(`nav-${page}`).classList.add('active');

  if (page === 'schedule') renderSchedule();
  if (page === 'clients')  renderClients();
  if (page === 'reports')  renderReport();
}

// ============================================================
// РАСПИСАНИЕ
// ============================================================

function renderSchedule() {
  const weekDays = getWeekDays(state.currentWeekStart);

  // Заголовок недели
  document.getElementById('week-range').textContent =
    `${formatMonthDay(weekDays[0])} – ${formatMonthDay(weekDays[6])}`;

  const grid = document.getElementById('schedule-grid');
  grid.innerHTML = '';

  const todayStr = formatDate(new Date());

  // ── Шапка дней
  const headerRow = document.createElement('div');
  headerRow.className = 'sched-header-row';
  headerRow.style.display = 'table-row';

  const spacer = document.createElement('div');
  spacer.className = 'sched-time-spacer';
  headerRow.appendChild(spacer);

  weekDays.forEach(day => {
    const cell = document.createElement('div');
    cell.className = 'sched-day-header';
    const isToday = formatDate(day) === todayStr;
    cell.innerHTML = `
      <span class="day-name">${DAY_NAMES_SHORT[day.getDay()]}</span>
      <span class="day-num${isToday ? ' today' : ''}">${day.getDate()}</span>
    `;
    headerRow.appendChild(cell);
  });

  grid.appendChild(headerRow);

  // ── Строки по часам
  const now = new Date();

  for (let hour = WORK_START; hour < WORK_END; hour++) {
    const row = document.createElement('div');
    row.className = 'sched-time-row';
    row.style.display = 'table-row';

    // Метка времени
    const timeCell = document.createElement('div');
    timeCell.className = 'sched-time-label';
    timeCell.textContent = formatTime(hour);
    row.appendChild(timeCell);

    weekDays.forEach(day => {
      const dateStr = formatDate(day);
      const slotWrapper = document.createElement('div');
      slotWrapper.className = 'sched-slot-cell';

      const appt = state.appointments.find(a => a.date === dateStr && a.hour === hour);

      // Прошедший ли слот?
      const slotTime = new Date(day);
      slotTime.setHours(hour, 0, 0, 0);
      const isPast = slotTime < now;

      const slot = document.createElement('button');

      if (appt) {
        const client = state.clients.find(c => c.id === appt.clientId);
        const name = client ? client.name : '?';
        slot.className = `slot booked ${appt.status}`;
        slot.innerHTML = `<span class="slot-client-name">${name}</span>`;
        slot.addEventListener('click', () => openAppointmentModal(appt.id));
      } else {
        slot.className = `slot${isPast ? ' past' : ''}`;
        slot.textContent = '+';
        if (!isPast) {
          slot.addEventListener('click', () => openBookModal(dateStr, hour));
        } else {
          slot.disabled = true;
        }
      }

      slotWrapper.appendChild(slot);
      row.appendChild(slotWrapper);
    });

    grid.appendChild(row);
  }
}

// ============================================================
// МОДАЛЬ: ЗАПИСЬ КЛИЕНТА
// ============================================================

function openBookModal(date, hour) {
  ctx.bookingSlot = { date, hour };

  const dayObj = parseDate(date);
  const timeStr = `${DAY_NAMES_FULL[dayObj.getDay()]}, ${dayObj.getDate()} ${MONTHS_GEN[dayObj.getMonth()]} • ${formatTime(hour)} – ${formatTime(hour + 1 === 24 ? 0 : hour + 1)}`;
  document.getElementById('modal-book-time').textContent = timeStr;

  document.getElementById('modal-client-search').value = '';
  renderModalClientsList('');
  openModal('modal-book');

  // Авто-фокус на поиске
  setTimeout(() => document.getElementById('modal-client-search').focus(), 350);
}

function renderModalClientsList(query) {
  const container = document.getElementById('modal-clients-list');
  container.innerHTML = '';

  let list = state.clients;
  if (query.trim()) {
    const q = query.toLowerCase();
    list = list.filter(c =>
      c.name.toLowerCase().includes(q) ||
      c.phone.replace(/\D/g,'').includes(q.replace(/\D/g,''))
    );
  }

  if (list.length === 0) {
    container.innerHTML = emptyState('👤', query ? 'Клиент не найден' : 'Добавьте первого клиента');
    return;
  }

  list.forEach(client => {
    const card = createClientCard(client, true);
    card.addEventListener('click', () => bookClientToSlot(client.id));
    container.appendChild(card);
  });
}

function bookClientToSlot(clientId) {
  if (!ctx.bookingSlot) return;

  const { date, hour } = ctx.bookingSlot;

  // Проверка: слот уже занят?
  if (state.appointments.find(a => a.date === date && a.hour === hour)) {
    showToast('❗ Это время уже занято!', true);
    return;
  }

  const appt = {
    id:        generateId(),
    clientId,
    date,
    hour,
    status:    'scheduled',
    price:     state.settings.pricePerHaircut,
    notified:  false,
    createdAt: new Date().toISOString(),
  };

  state.appointments.push(appt);
  saveState();
  closeModal('modal-book');
  renderSchedule();
  showToast('✅ Клиент записан!');
}

// ============================================================
// МОДАЛЬ: ДЕТАЛЬ ЗАПИСИ
// ============================================================

function openAppointmentModal(apptId) {
  ctx.viewingAppt = apptId;
  const appt   = state.appointments.find(a => a.id === apptId);
  if (!appt) return;
  const client = state.clients.find(c => c.id === appt.clientId);
  const name   = client ? client.name   : 'Неизвестно';
  const phone  = client ? client.phone  : '—';

  const dayObj = parseDate(appt.date);
  const dateLabel = `${DAY_NAMES_FULL[dayObj.getDay()]}, ${dayObj.getDate()} ${MONTHS_GEN[dayObj.getMonth()]}`;
  const timeLabel = `${formatTime(appt.hour)} – ${formatTime(appt.hour + 1 === 24 ? 0 : appt.hour + 1)}`;

  const statusMap = {
    scheduled: { text: 'Запланировано', icon: '🕐' },
    completed: { text: 'Пришёл',        icon: '✅' },
    missed:    { text: 'Не пришёл',     icon: '❌' },
  };
  const s = statusMap[appt.status] || statusMap.scheduled;

  document.getElementById('appt-detail-content').innerHTML = `
    <div class="appt-detail-row">
      <span class="appt-detail-icon">👤</span>
      <span class="appt-detail-label">Клиент</span>
      <span class="appt-detail-value">${name}</span>
    </div>
    <div class="appt-detail-row">
      <span class="appt-detail-icon">📞</span>
      <span class="appt-detail-label">Телефон</span>
      <span class="appt-detail-value">${phone}</span>
    </div>
    <div class="appt-detail-row">
      <span class="appt-detail-icon">📅</span>
      <span class="appt-detail-label">Дата</span>
      <span class="appt-detail-value">${dateLabel}</span>
    </div>
    <div class="appt-detail-row">
      <span class="appt-detail-icon">🕐</span>
      <span class="appt-detail-label">Время</span>
      <span class="appt-detail-value">${timeLabel}</span>
    </div>
    <div class="appt-detail-row">
      <span class="appt-detail-icon">💰</span>
      <span class="appt-detail-label">Цена</span>
      <span class="appt-detail-value">${appt.price.toLocaleString('ru')} сум</span>
    </div>
    <div class="appt-detail-row">
      <span class="appt-detail-icon">${s.icon}</span>
      <span class="appt-detail-label">Статус</span>
      <span class="appt-detail-value">
        <span class="status-badge ${appt.status}">${s.text}</span>
      </span>
    </div>
  `;

  // Кнопки действий
  const actions = document.getElementById('appt-actions');
  actions.innerHTML = '';

  if (appt.status === 'scheduled') {
    const btnCame = document.createElement('button');
    btnCame.className = 'btn-primary';
    btnCame.innerHTML = '✅ Пришёл';
    btnCame.addEventListener('click', () => setApptStatus(apptId, 'completed'));

    const btnMissed = document.createElement('button');
    btnMissed.className = 'btn-danger';
    btnMissed.innerHTML = '❌ Не пришёл';
    btnMissed.addEventListener('click', () => setApptStatus(apptId, 'missed'));

    actions.appendChild(btnCame);
    actions.appendChild(btnMissed);
  } else {
    const btnReset = document.createElement('button');
    btnReset.className = 'btn-outline';
    btnReset.innerHTML = '🔄 Сбросить';
    btnReset.style.gridColumn = '1';
    btnReset.addEventListener('click', () => setApptStatus(apptId, 'scheduled'));
    actions.appendChild(btnReset);
  }

  const btnDelete = document.createElement('button');
  btnDelete.className = 'btn-danger';
  btnDelete.innerHTML = '🗑 Удалить';
  if (appt.status !== 'scheduled') btnDelete.style.gridColumn = '2';
  btnDelete.addEventListener('click', () => deleteAppointment(apptId));
  actions.appendChild(btnDelete);

  openModal('modal-appointment');
}

function setApptStatus(apptId, status) {
  const appt = state.appointments.find(a => a.id === apptId);
  if (!appt) return;
  appt.status = status;
  saveState();
  closeModal('modal-appointment');
  renderSchedule();
  if (currentPage === 'reports') renderReport();
  const msg = status === 'completed' ? '✅ Отмечен как пришедший!' : status === 'missed' ? '❌ Отмечен как не пришедший!' : '🔄 Статус сброшен';
  showToast(msg);
}

function deleteAppointment(apptId) {
  state.appointments = state.appointments.filter(a => a.id !== apptId);
  saveState();
  closeModal('modal-appointment');
  renderSchedule();
  if (currentPage === 'reports') renderReport();
  showToast('🗑 Запись удалена');
}

// ============================================================
// КЛИЕНТЫ
// ============================================================

function renderClients(query = '') {
  const list = document.getElementById('clients-list');
  list.innerHTML = '';

  let clients = [...state.clients];
  if (query.trim()) {
    const q = query.toLowerCase();
    clients = clients.filter(c =>
      c.name.toLowerCase().includes(q) ||
      c.phone.replace(/\D/g,'').includes(q.replace(/\D/g,''))
    );
  }

  if (clients.length === 0) {
    list.innerHTML = emptyState('👥', query ? 'Ничего не найдено' : 'Клиентов пока нет.\nНажмите «Добавить»!');
    return;
  }

  clients.forEach(client => {
    const lastAppt = getLastAppointment(client.id);
    const card = createClientCard(client, false, lastAppt);
    card.addEventListener('click', () => openEditClientModal(client.id));
    list.appendChild(card);
  });
}

function createClientCard(client, compact = false, lastAppt = null) {
  const card = document.createElement('div');
  card.className = 'client-card';

  const initials = getInitials(client.name);

  let metaHtml = '';
  if (!compact && lastAppt) {
    const daysAgo = Math.floor((Date.now() - new Date(lastAppt.date + 'T00:00:00').getTime()) / 86400000);
    metaHtml = `<div class="client-meta">📅 ${daysAgo === 0 ? 'сегодня' : daysAgo + ' дн.'}</div>`;
  }

  card.innerHTML = `
    <div class="client-avatar">${initials}</div>
    <div class="client-info">
      <div class="client-name">${client.name}</div>
      <div class="client-phone">📞 ${client.phone}</div>
    </div>
    ${metaHtml}
  `;

  return card;
}

function getLastAppointment(clientId) {
  const appts = state.appointments
    .filter(a => a.clientId === clientId)
    .sort((a, b) => b.date.localeCompare(a.date) || b.hour - a.hour);
  return appts[0] || null;
}

// ── Открытие модали добавления/редактирования
function openAddClientModal(returnToBook = false) {
  ctx.editingClient = null;
  document.getElementById('add-client-modal-title').textContent = 'Добавить клиента';
  document.getElementById('new-client-name').value  = '';
  document.getElementById('new-client-phone').value = '';
  document.getElementById('save-client-btn').dataset.returnToBook = returnToBook ? '1' : '0';
  closeModal('modal-book');
  openModal('modal-add-client');
  setTimeout(() => document.getElementById('new-client-name').focus(), 350);
}

function openEditClientModal(clientId) {
  const client = state.clients.find(c => c.id === clientId);
  if (!client) return;
  ctx.editingClient = clientId;
  document.getElementById('add-client-modal-title').textContent = 'Редактировать клиента';
  document.getElementById('new-client-name').value  = client.name;
  document.getElementById('new-client-phone').value = client.phone;
  document.getElementById('save-client-btn').dataset.returnToBook = '0';
  openModal('modal-add-client');
}

function saveClient() {
  const name  = document.getElementById('new-client-name').value.trim();
  const phone = document.getElementById('new-client-phone').value.trim();

  if (!name)  { showToast('❗ Введите имя клиента', true); return; }
  if (!phone) { showToast('❗ Введите номер телефона', true); return; }

  const returnToBook = document.getElementById('save-client-btn').dataset.returnToBook === '1';

  if (ctx.editingClient) {
    // Редактирование
    const client = state.clients.find(c => c.id === ctx.editingClient);
    if (client) { client.name = name; client.phone = phone; }
    saveState();
    closeModal('modal-add-client');
    renderClients(document.getElementById('client-search').value);
    renderSchedule();
    showToast('✅ Клиент обновлён!');
  } else {
    // Новый клиент
    const newClient = {
      id:        generateId(),
      name,
      phone,
      createdAt: new Date().toISOString(),
    };
    state.clients.push(newClient);
    saveState();
    closeModal('modal-add-client');

    if (returnToBook && ctx.bookingSlot) {
      // Вернуться к модали записи и выбрать нового клиента
      renderModalClientsList('');
      openModal('modal-book');
    } else {
      renderClients(document.getElementById('client-search').value);
    }
    showToast('✅ Клиент добавлен!');
  }
}

// ============================================================
// ОТЧЁТЫ
// ============================================================

function renderReport() {
  const date    = state.reportDate;
  const dateStr = formatDate(date);

  // Дата
  const label = isToday(date)
    ? `Сегодня, ${date.getDate()} ${MONTHS_GEN[date.getMonth()]}`
    : `${DAY_NAMES_FULL[date.getDay()]}, ${date.getDate()} ${MONTHS_GEN[date.getMonth()]}`;
  document.getElementById('report-date-label').textContent = label;

  // Записи за этот день
  const dayAppts = state.appointments.filter(a => a.date === dateStr);
  const completed = dayAppts.filter(a => a.status === 'completed');
  const missed    = dayAppts.filter(a => a.status === 'missed');
  const scheduled = dayAppts.filter(a => a.status === 'scheduled');
  const totalEarned = completed.reduce((sum, a) => sum + (a.price || 0), 0);

  // Статистические карточки
  document.getElementById('report-stats').innerHTML = `
    <div class="stat-card green">
      <div class="stat-label">💰 Заработано</div>
      <div class="stat-value green">${(totalEarned).toLocaleString('ru')}</div>
      <div class="stat-sub">сум</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">👥 Всего записей</div>
      <div class="stat-value white">${dayAppts.length}</div>
      <div class="stat-sub">клиентов</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">✅ Пришли</div>
      <div class="stat-value green">${completed.length}</div>
      <div class="stat-sub">человек</div>
    </div>
    <div class="stat-card danger">
      <div class="stat-label">❌ Не пришли</div>
      <div class="stat-value danger">${missed.length}</div>
      <div class="stat-sub">человек</div>
    </div>
  `;

  // Пришедшие
  renderReportList('report-attended', completed, 'completed');
  // Не пришедшие
  renderReportList('report-missed',   missed,    'missed');
  // Запланированные
  renderReportList('report-scheduled', scheduled, 'scheduled');
}

function renderReportList(containerId, appts, status) {
  const container = document.getElementById(containerId);
  container.innerHTML = '';

  if (appts.length === 0) {
    container.innerHTML = `<div style="color:var(--text-3);font-size:13px;padding:8px 0;">Нет записей</div>`;
    return;
  }

  appts.sort((a, b) => a.hour - b.hour).forEach(appt => {
    const client = state.clients.find(c => c.id === appt.clientId);
    const name   = client ? client.name  : 'Неизвестно';
    const phone  = client ? client.phone : '—';
    const initials = client ? getInitials(client.name) : '?';

    const row = document.createElement('div');
    row.className = `report-client-row ${status}`;
    row.innerHTML = `
      <div class="client-avatar" style="width:38px;height:38px;font-size:13px;">${initials}</div>
      <div class="client-info">
        <div class="client-name">${name}</div>
        <div class="client-phone">${formatTime(appt.hour)} – ${formatTime(appt.hour + 1 === 24 ? 0 : appt.hour + 1)}</div>
      </div>
      <div class="client-meta">${appt.price.toLocaleString('ru')} сум</div>
    `;
    row.addEventListener('click', () => { showPage('schedule'); openAppointmentModal(appt.id); });
    container.appendChild(row);
  });
}

// ============================================================
// НАСТРОЙКИ
// ============================================================

function openSettings() {
  document.getElementById('setting-price').value = state.settings.pricePerHaircut;
  document.getElementById('setting-name').value  = state.settings.shopName;
  openModal('modal-settings');
}

function saveSettings() {
  const price = parseInt(document.getElementById('setting-price').value, 10);
  const name  = document.getElementById('setting-name').value.trim();

  if (!isNaN(price) && price >= 0) state.settings.pricePerHaircut = price;
  if (name) {
    state.settings.shopName = name;
    document.querySelector('.header-title').textContent = name;
  }

  saveState();
  closeModal('modal-settings');
  showToast('✅ Настройки сохранены!');
}

// ============================================================
// УВЕДОМЛЕНИЯ (напоминания за 1 час)
// ============================================================

async function requestNotificationPermission() {
  if (!('Notification' in window)) return;
  if (Notification.permission === 'default') {
    await Notification.requestPermission();
  }
}

function checkReminders() {
  const now   = new Date();
  const today = formatDate(now);

  state.appointments.forEach(appt => {
    if (appt.status !== 'scheduled') return;
    if (appt.notified) return;
    if (appt.date !== today) return;

    const apptTime = new Date();
    apptTime.setHours(appt.hour, 0, 0, 0);

    const diffMinutes = (apptTime - now) / 60000;

    if (diffMinutes > 0 && diffMinutes <= REMINDER_MIN) {
      appt.notified = true;
      saveState();

      const client = state.clients.find(c => c.id === appt.clientId);
      const name   = client ? client.name : 'Клиент';

      // Браузерное уведомление
      if (Notification.permission === 'granted') {
        new Notification('✂ Барбершоп — Напоминание', {
          body: `${name} записан на ${formatTime(appt.hour)}. До начала ~${Math.round(diffMinutes)} мин.`,
          icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="20" fill="%2322c55e"/><text y=".9em" font-size="80" x="10">✂</text></svg>',
          tag:  `reminder-${appt.id}`,
        });
      }

      // Баннер в приложении
      showReminderBanner(name, appt.hour, Math.round(diffMinutes));
    }
  });
}

function showReminderBanner(clientName, hour, minutesLeft) {
  // Показываем баннер на странице расписания
  const page = document.getElementById('page-schedule');

  const banner = document.createElement('div');
  banner.className = 'reminder-banner';
  banner.innerHTML = `
    <span class="reminder-banner-icon">🔔</span>
    <div class="reminder-banner-text">
      <div class="reminder-banner-title">Напоминание о записи!</div>
      <div class="reminder-banner-desc">${clientName} — ${formatTime(hour)}. Осталось ~${minutesLeft} мин.</div>
    </div>
  `;

  // Вставить после week-nav
  const weekNav = page.querySelector('.week-nav');
  weekNav.insertAdjacentElement('afterend', banner);

  setTimeout(() => banner.remove(), 15000);
}

// ============================================================
// ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ
// ============================================================

function openModal(id) {
  document.getElementById(id).classList.remove('hidden');
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
}

let toastTimer = null;
function showToast(message, isError = false) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.className   = `toast${isError ? ' error' : ''}`;
  toast.classList.remove('hidden');

  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add('hidden'), 3000);
}

function emptyState(icon, text) {
  return `
    <div class="empty-state">
      <span class="empty-state-icon">${icon}</span>
      <p>${text.replace(/\n/g, '<br>')}</p>
    </div>
  `;
}

// ============================================================
// ИНИЦИАЛИЗАЦИЯ СОБЫТИЙ
// ============================================================

function initEvents() {

  // ── Нижняя навигация
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => showPage(btn.dataset.page));
  });

  // ── Неделя назад / вперёд
  document.getElementById('prev-week').addEventListener('click', () => {
    state.currentWeekStart.setDate(state.currentWeekStart.getDate() - 7);
    renderSchedule();
  });

  document.getElementById('next-week').addEventListener('click', () => {
    state.currentWeekStart.setDate(state.currentWeekStart.getDate() + 7);
    renderSchedule();
  });

  // ── Закрытие модали записи
  document.getElementById('modal-book-close').addEventListener('click', () => closeModal('modal-book'));
  document.getElementById('modal-book').addEventListener('click', e => {
    if (e.target === e.currentTarget) closeModal('modal-book');
  });

  // ── Поиск в модали записи
  document.getElementById('modal-client-search').addEventListener('input', e => {
    renderModalClientsList(e.target.value);
  });

  // ── Добавить нового клиента из модали записи
  document.getElementById('modal-add-new-client').addEventListener('click', () => {
    openAddClientModal(true);
  });

  // ── Закрытие модали детали записи
  document.getElementById('modal-appt-close').addEventListener('click', () => closeModal('modal-appointment'));
  document.getElementById('modal-appointment').addEventListener('click', e => {
    if (e.target === e.currentTarget) closeModal('modal-appointment');
  });

  // ── Добавить клиента (кнопка на странице)
  document.getElementById('add-client-btn').addEventListener('click', () => openAddClientModal(false));

  // ── Поиск клиентов
  document.getElementById('client-search').addEventListener('input', e => {
    renderClients(e.target.value);
  });

  // ── Закрытие модали добавления клиента
  document.getElementById('modal-add-close').addEventListener('click', () => closeModal('modal-add-client'));
  document.getElementById('modal-add-client').addEventListener('click', e => {
    if (e.target === e.currentTarget) closeModal('modal-add-client');
  });

  // ── Сохранить клиента
  document.getElementById('save-client-btn').addEventListener('click', saveClient);

  // Сохранение клиента по Enter
  ['new-client-name', 'new-client-phone'].forEach(id => {
    document.getElementById(id).addEventListener('keydown', e => {
      if (e.key === 'Enter') saveClient();
    });
  });

  // ── Настройки
  document.getElementById('settings-btn').addEventListener('click', openSettings);
  document.getElementById('settings-close').addEventListener('click', () => closeModal('modal-settings'));
  document.getElementById('modal-settings').addEventListener('click', e => {
    if (e.target === e.currentTarget) closeModal('modal-settings');
  });
  document.getElementById('save-settings-btn').addEventListener('click', saveSettings);

  // ── Отчёт: навигация по дням
  document.getElementById('report-prev-day').addEventListener('click', () => {
    state.reportDate.setDate(state.reportDate.getDate() - 1);
    renderReport();
  });
  document.getElementById('report-next-day').addEventListener('click', () => {
    state.reportDate.setDate(state.reportDate.getDate() + 1);
    renderReport();
  });
}

// ============================================================
// ЗАПУСК
// ============================================================

async function init() {
  loadState();
  initEvents();

  // Запросить разрешение на уведомления
  await requestNotificationPermission();

  // Первый рендер
  showPage('schedule');

  // Проверять напоминания каждую минуту
  checkReminders();
  setInterval(checkReminders, 60_000);

  // Применить имя магазина из настроек
  if (state.settings.shopName) {
    document.querySelector('.header-title').textContent = state.settings.shopName;
  }

  console.log('✂ Барбершоп запущен');
}

document.addEventListener('DOMContentLoaded', init);
