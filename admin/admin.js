'use strict';

const elements = Object.fromEntries([
  'access-token', 'admin-status', 'admin-title', 'bookings-empty', 'bookings-list',
  'cancel-week-edit', 'login-form', 'logout', 'refresh', 'week-arrival',
  'week-deposit', 'week-enabled', 'week-form', 'week-form-title', 'week-total',
  'weeks-empty', 'weeks-list', 'workspace',
].map(id => [id, document.getElementById(id)]));

const moneyFormat = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const stayDateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'UTC' });
const localDateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
const localTimeZone = localDateFormat.resolvedOptions().timeZone;
const statusNames = {
  requested: 'Demande à valider',
  card_pending: 'Paiement par carte en attente',
  transfer_pending: 'Virement à recevoir',
  confirmed: 'Confirmée',
  expired: 'Expirée',
  cancelled: 'Annulée',
};

let accessToken = '';
let busy = false;

function makeElement(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function makeButton(text, callback, variant = 'btn--outline') {
  const button = makeElement('button', text, `btn btn--sm ${variant}`);
  button.type = 'button';
  button.addEventListener('click', callback);
  return button;
}

function showStatus(message, error = false) {
  elements['admin-status'].textContent = message;
  elements['admin-status'].dataset.error = String(error);
}

function setBusy(next) {
  busy = next;
  elements.workspace.setAttribute('aria-busy', String(next));
  document.querySelectorAll('button').forEach(button => { button.disabled = next; });
}

async function perform(progress, operation, success) {
  if (busy) return;
  setBusy(true);
  showStatus(progress);
  try {
    await operation();
    showStatus(success);
  } catch (error) {
    showStatus(error.message || 'Une erreur est survenue. Réessayez.', true);
  } finally {
    setBusy(false);
  }
}

function resetWeekForm() {
  elements['week-form'].reset();
  elements['week-arrival'].readOnly = false;
  elements['week-form-title'].textContent = 'Ajouter une semaine';
  elements['cancel-week-edit'].hidden = true;
}

function clearSession() {
  accessToken = '';
  elements['access-token'].value = '';
  elements['weeks-list'].replaceChildren();
  elements['bookings-list'].replaceChildren();
  resetWeekForm();
  elements.workspace.hidden = true;
  elements.logout.hidden = true;
  elements['login-form'].hidden = false;
}

async function adminRequest(payload) {
  const options = {
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(15000),
  };
  if (payload) {
    options.method = 'POST';
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(payload);
  }

  let response;
  try {
    response = await fetch('/api/admin', options);
  } catch {
    throw new Error('Impossible de joindre le serveur. Actualisez avant de réessayer.');
  }

  if (response.status === 401 || response.status === 403) {
    clearSession();
    elements['access-token'].focus();
    throw new Error('Accès refusé. Vérifiez le jeton et reconnectez-vous.');
  }

  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    throw new Error(result?.message || 'Le serveur n’a pas pu traiter la demande.');
  }
  return result;
}

function formatAmount(cents) {
  return moneyFormat.format(cents / 100);
}

function formatStayDate(value) {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? 'Date inconnue' : stayDateFormat.format(date);
}

function formatLocalDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date inconnue' : localDateFormat.format(date);
}

function editWeek(week) {
  elements['week-arrival'].value = week.arrival;
  elements['week-arrival'].readOnly = true;
  elements['week-total'].value = (week.totalCents / 100).toFixed(2);
  elements['week-deposit'].value = (week.depositCents / 100).toFixed(2);
  elements['week-enabled'].checked = week.enabled;
  elements['week-form-title'].textContent = `Modifier la semaine du ${formatStayDate(week.arrival)}`;
  elements['cancel-week-edit'].hidden = false;
  elements['week-total'].focus();
}

function renderWeeks(weeks) {
  const entries = [...weeks].sort((a, b) => a.arrival.localeCompare(b.arrival)).map(week => {
    const item = makeElement('li', undefined, 'admin-week');
    const details = makeElement('div');
    details.append(
      makeElement('strong', `Du ${formatStayDate(week.arrival)} au ${formatStayDate(week.departure)}`),
      makeElement('p', `${formatAmount(week.totalCents)} · Acompte ${formatAmount(week.depositCents)}`, 'admin-detail'),
      makeElement('p', week.available ? 'Disponible' : week.enabled ? 'Indisponible' : 'Fermée à la réservation', 'admin-detail'),
    );
    const edit = makeButton('Modifier', () => editWeek(week));
    edit.setAttribute('aria-label', `Modifier la semaine du ${formatStayDate(week.arrival)}`);
    item.append(details, edit);
    return item;
  });
  elements['weeks-list'].replaceChildren(...entries);
  elements['weeks-empty'].hidden = entries.length > 0;
}

function changeBooking(action, id, confirmation, success, expiresAt) {
  if (busy || !window.confirm(confirmation)) return;
  const payload = { action, id };
  if (expiresAt) payload.expiresAt = expiresAt;
  void perform('Mise à jour de la réservation…', async () => {
    await updateAdmin(payload);
    elements['admin-title'].focus();
  }, success);
}

function addBookingActions(item, booking) {
  const controls = makeElement('div', undefined, 'admin-controls');
  const copyText = 'Copier le lien voyageur';
  const copy = makeButton(copyText, async () => {
    const url = new URL('/', window.location.origin);
    url.searchParams.set('reservation', booking.id);
    url.hash = 'reservation';
    const link = url.href;
    try {
      await navigator.clipboard.writeText(link);
      copy.textContent = 'Lien copié';
      showStatus('Lien voyageur copié.');
      setTimeout(() => { copy.textContent = copyText; }, 2500);
    } catch {
      window.prompt('Copiez le lien à transmettre au voyageur.', link);
    }
  });
  controls.append(copy);
  if (booking.status === 'requested') {
    const form = makeElement('form', undefined, 'admin-transfer');
    form.method = 'post';
    const label = makeElement('label', `Échéance facultative (${localTimeZone})`, 'admin-field');
    const dateInput = makeElement('input');
    dateInput.type = 'datetime-local';
    const approve = makeElement('button', 'Accepter la demande', 'btn btn--sm admin-primary');
    approve.type = 'submit';
    label.append(dateInput);
    form.append(label, approve);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const date = dateInput.value ? new Date(dateInput.value) : null;
      if (date && (!Number.isFinite(date.getTime()) || date.getTime() <= Date.now())) {
        showStatus('Choisissez une échéance future pour le virement.', true);
        dateInput.focus();
        return;
      }
      const deadline = date ? ` jusqu’au ${formatLocalDate(date)}` : ' pour 48 heures';
      changeBooking('approveTransfer', booking.id, `Accepter la demande et bloquer cette semaine${deadline} ?`, 'Demande acceptée. Virement en attente.', date?.toISOString());
    });
    item.append(form, makeElement('p', 'Si vous laissez le champ vide, le délai est de 48 heures.', 'admin-detail'));
  }
  if (booking.status === 'transfer_pending') {
    controls.append(makeButton('Confirmer le virement reçu', () => {
      changeBooking('confirmTransfer', booking.id, `L’acompte de ${formatAmount(booking.depositCents)} est-il arrivé sur le compte bancaire ?`, 'Virement reçu. Réservation confirmée.');
    }, 'admin-primary'));
  }
  if (booking.status === 'requested' || booking.status === 'transfer_pending') {
    controls.append(makeButton('Annuler la demande', () => {
      changeBooking('cancelTransfer', booking.id, 'Annuler cette demande de virement ?', 'Demande annulée.');
    }));
  }
  if (booking.status === 'confirmed') {
    controls.append(makeButton('Annuler la réservation', () => {
      changeBooking(
        'cancelConfirmed',
        booking.id,
        'Annuler cette réservation et libérer la semaine ? L’annulation concerne uniquement le calendrier. Si un remboursement est dû, effectuez-le avant de confirmer.',
        'Réservation annulée. Le créneau est libéré.',
      );
    }));
  }
  item.append(controls);
}

function renderBookings(bookings, weeks) {
  const weeksById = new Map(weeks.map(week => [week.id, week]));
  const entries = [...bookings].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).map(booking => {
    const week = weeksById.get(booking.weekId);
    const item = makeElement('li', undefined, 'admin-booking');
    const status = makeElement('span', statusNames[booking.status] || 'Statut inconnu', 'admin-pill');
    status.dataset.state = booking.status;
    const dates = week ? `Du ${formatStayDate(week.arrival)} au ${formatStayDate(week.departure)}` : `Semaine du ${formatStayDate(booking.weekId)}`;
    const method = booking.method === 'card' ? 'Carte bancaire' : 'Virement bancaire';
    const guests = `${booking.guests} ${booking.guests === 1 ? 'voyageur' : 'voyageurs'}`;
    item.append(
      status,
      makeElement('h3', booking.name),
      makeElement('p', `${dates} · ${guests} · ${method}`),
      makeElement('p', `${booking.email} · Référence ${booking.id}`, 'admin-detail'),
      makeElement('p', `${formatAmount(booking.totalCents)} · Acompte ${formatAmount(booking.depositCents)}`, 'admin-detail'),
      makeElement('p', `Demande du ${formatLocalDate(booking.createdAt)}`, 'admin-detail'),
    );
    if (booking.expiresAt && ['card_pending', 'transfer_pending'].includes(booking.status)) {
      item.append(makeElement('p', `Échéance du paiement le ${formatLocalDate(booking.expiresAt)}`, 'admin-detail'));
    }
    addBookingActions(item, booking);
    return item;
  });
  elements['bookings-list'].replaceChildren(...entries);
  elements['bookings-empty'].hidden = entries.length > 0;
}

async function loadAdmin() {
  const { weeks, bookings } = await adminRequest();
  if (!Array.isArray(weeks) || !Array.isArray(bookings)) {
    throw new Error('La réponse du serveur est incomplète.');
  }
  renderWeeks(weeks);
  renderBookings(bookings, weeks);
}

async function updateAdmin(payload) {
  const result = await adminRequest(payload);
  if (result.ok !== true) throw new Error(result.message || 'La mise à jour a échoué.');
  try {
    await loadAdmin();
  } catch {
    throw new Error('Modification enregistrée. Sélectionnez Actualiser pour voir le résultat.');
  }
}

function readCents(input) {
  const match = input.value.match(/^(\d+)(?:\.(\d{1,2}))?$/);
  return match ? Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0')) : NaN;
}

elements['login-form'].addEventListener('submit', event => {
  event.preventDefault();
  if (busy) return;
  const entered = elements['access-token'].value.trim();
  if (!entered) {
    showStatus('Saisissez le jeton d’accès.', true);
    return;
  }
  accessToken = entered;
  elements['access-token'].value = '';
  void perform('Connexion…', async () => {
    try {
      await loadAdmin();
    } catch (error) {
      accessToken = '';
      throw error;
    }
    elements['login-form'].hidden = true;
    elements.workspace.hidden = false;
    elements.logout.hidden = false;
    elements['admin-title'].focus();
  }, 'Connexion établie.');
});

elements.logout.addEventListener('click', () => {
  if (busy) return;
  clearSession();
  showStatus('Vous êtes déconnecté.');
  elements['access-token'].focus();
});

elements.refresh.addEventListener('click', () => {
  void perform('Actualisation…', loadAdmin, 'Calendrier et réservations actualisés.');
});

elements['cancel-week-edit'].addEventListener('click', () => {
  resetWeekForm();
  elements['week-arrival'].focus();
});

elements['week-form'].addEventListener('submit', event => {
  event.preventDefault();
  if (busy) return;
  const id = elements['week-arrival'].value;
  if (new Date(`${id}T00:00:00Z`).getUTCDay() !== 6) {
    showStatus('Sélectionnez un samedi pour la date d’arrivée.', true);
    elements['week-arrival'].focus();
    return;
  }

  const totalCents = readCents(elements['week-total']);
  const depositCents = readCents(elements['week-deposit']);
  if (!Number.isSafeInteger(totalCents) || !Number.isSafeInteger(depositCents) || depositCents < 1 || totalCents < depositCents) {
    showStatus('Indiquez un acompte positif qui ne dépasse pas le tarif total.', true);
    elements['week-deposit'].focus();
    return;
  }

  const enabled = elements['week-enabled'].checked;
  void perform('Enregistrement…', async () => {
    await updateAdmin({ action: 'saveWeek', id, totalCents, depositCents, enabled });
    resetWeekForm();
    elements['week-arrival'].focus();
  }, 'Semaine enregistrée.');
});

elements['login-form'].hidden = false;
