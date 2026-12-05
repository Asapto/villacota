/* Villa Cottajolo — réservation directe */
(() => {
  'use strict';

  const form = document.getElementById('booking-form');
  const heading = document.getElementById('booking-title');
  const weekSelect = document.getElementById('booking-week');
  const weekNote = document.getElementById('booking-week-note');
  const prices = document.getElementById('booking-prices');
  const total = document.getElementById('booking-total');
  const deposit = document.getElementById('booking-deposit');
  const balance = document.getElementById('booking-balance');
  const availability = document.getElementById('booking-availability');
  const retry = document.getElementById('booking-retry');
  const help = document.getElementById('booking-help');
  const submit = document.getElementById('booking-submit');
  const formError = document.getElementById('booking-error');
  const result = document.getElementById('booking-result');
  const resultStatus = document.getElementById('booking-result-status');
  const resultDetails = document.getElementById('booking-result-details');
  const resultError = document.getElementById('booking-result-error');
  const transferInstructions = document.getElementById('booking-transfer-instructions');
  const confirmation = document.getElementById('booking-confirmation');
  const refresh = document.getElementById('booking-refresh');
  const copyReceipt = document.getElementById('booking-copy');
  const copyNote = document.getElementById('booking-copy-note');
  const back = document.getElementById('booking-back');
  const methods = Array.from(form.querySelectorAll('input[name="method"]'));
  const termsText = document.getElementById('booking-terms');
  const privacyText = document.getElementById('booking-privacy');
  const acceptsTerms = document.getElementById('booking-accept-terms');

  const currency = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
  const dates = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const dateTime = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Paris' });
  const euros = (cents) => currency.format(cents / 100);
  const isoDate = (date) => new Date(`${date}T00:00:00Z`);
  const validDate = (date) => {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const parsed = isoDate(date);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
  };
  const validAmount = (cents) => Number.isSafeInteger(cents) && cents >= 0;
  const weekLabel = (week) => `Du ${dates.format(isoDate(week.arrival))} au ${dates.format(isoDate(week.departure))}`;

  const STATUS = {
    requested: 'Votre demande a bien été reçue. Mélanie vous contactera pour la suite.',
    card_pending: 'Le paiement par carte est en attente de confirmation.',
    transfer_pending: 'Votre demande est acceptée. La réservation sera confirmée après réception du virement.',
    confirmed: 'Votre séjour est confirmé.',
    expired: 'Le délai de réservation a expiré. Vous pouvez revenir aux disponibilités.',
    cancelled: 'La réservation est annulée. Vous pouvez revenir aux disponibilités.',
  };

  let weeks = new Map();
  let lastSubmission;
  let activeReference;
  let statusTimer;
  let termsVersion;

  async function request(url, options) {
    const response = await fetch(url, { cache: 'no-store', ...options });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data || typeof data !== 'object') {
      const error = new Error(typeof data?.message === 'string' ? data.message : '');
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function showQuote() {
    const week = weeks.get(weekSelect.value);
    prices.hidden = !week;
    weekNote.textContent = week ? weekLabel(week) : 'Sélectionnez une semaine pour voir le tarif.';
    if (!week) return;

    total.textContent = euros(week.totalCents);
    deposit.textContent = euros(week.depositCents);
    balance.textContent = euros(week.totalCents - week.depositCents);
  }

  function showSubmitLabel() {
    submit.textContent = form.elements.method.value === 'transfer' ? 'Envoyer la demande' : 'Continuer vers le paiement';
  }

  function showMethods(enabled = { card: true, transfer: true }) {
    for (const method of methods) {
      method.disabled = enabled[method.value] !== true;
      method.closest('label').hidden = method.disabled;
    }
    const available = methods.filter((method) => !method.disabled);
    if (available.length && !available.some((method) => method.checked)) available[0].checked = true;
    showSubmitLabel();
    return available.length > 0;
  }

  function showPolicies(policies) {
    const configured = ['version', 'terms', 'privacy'].every((key) =>
      typeof policies?.[key] === 'string' && policies[key].trim().length > 0);
    const nextVersion = configured ? policies.version : undefined;
    if (termsVersion !== nextVersion) acceptsTerms.checked = false;
    termsVersion = nextVersion;
    termsText.textContent = configured ? policies.terms : '';
    privacyText.textContent = configured ? policies.privacy : '';
    return configured;
  }

  async function loadWeeks() {
    form.hidden = true;
    retry.hidden = true;
    help.hidden = true;
    availability.hidden = false;
    availability.textContent = 'Vérification des disponibilités…';
    const selected = weekSelect.value;

    try {
      const data = await request('/api/availability');
      if (!Array.isArray(data.weeks)) throw new Error();
      const offers = data.weeks.filter((week) => week?.available === true && week.id === week.arrival &&
        validDate(week.arrival) && validDate(week.departure) && week.departure > week.arrival &&
        typeof week.currency === 'string' && week.currency.toUpperCase() === 'EUR' && validAmount(week.totalCents) &&
        validAmount(week.depositCents) && week.depositCents <= week.totalCents);
      offers.sort((first, second) => first.arrival.localeCompare(second.arrival));
      weeks = new Map(offers.map((week) => [week.id, week]));
      weekSelect.replaceChildren(new Option('Sélectionner une semaine', ''));
      for (const week of weeks.values()) {
        weekSelect.add(new Option(`${weekLabel(week)} · ${euros(week.totalCents)}`, week.id));
      }
      weekSelect.value = weeks.has(selected) ? selected : '';
      showQuote();
      const hasMethods = showMethods(data.methods ?? undefined);
      const hasPolicies = showPolicies(data.policies);
      const canBook = hasMethods && hasPolicies;
      form.hidden = !canBook || weeks.size === 0;
      availability.hidden = !form.hidden;
      help.hidden = !form.hidden;
      if (!canBook) availability.textContent = 'La réservation en ligne est momentanément indisponible.';
      else availability.textContent = weeks.size === 0 ? 'Aucune semaine n’est proposée à la réservation pour le moment.' : '';
    } catch {
      weeks.clear();
      availability.textContent = 'Les disponibilités sont momentanément inaccessibles.';
      retry.hidden = false;
      help.hidden = false;
    }
  }

  function updateUrl(reference) {
    const url = new URL(window.location.href);
    if (reference) url.searchParams.set('reservation', reference);
    else url.searchParams.delete('reservation');
    url.hash = 'reservation';
    window.history.replaceState(null, '', url);
  }

  function showResult(reference, initialText) {
    activeReference = reference;
    heading.textContent = 'Votre réservation';
    form.hidden = true;
    retry.hidden = true;
    help.hidden = true;
    availability.hidden = true;
    result.hidden = false;
    resultStatus.textContent = initialText;
    resultDetails.hidden = true;
    resultError.textContent = '';
    transferInstructions.hidden = true;
    confirmation.hidden = true;
    confirmation.removeAttribute('href');
    refresh.hidden = false;
    copyReceipt.hidden = true;
    copyNote.textContent = '';
  }

  function renderStatus(booking, reference) {
    if (!Object.hasOwn(STATUS, booking.status)) throw new Error();
    resultStatus.textContent = STATUS[booking.status];
    const details = [`Référence ${reference}`];
    if (validDate(booking.arrival) && validDate(booking.departure)) details.push(weekLabel(booking));
    if (validAmount(booking.totalCents)) details.push(`Total ${euros(booking.totalCents)}`);
    if (validAmount(booking.depositCents)) details.push(`Acompte ${euros(booking.depositCents)}`);
    const expiry = Date.parse(booking.expiresAt);
    if (['card_pending', 'transfer_pending'].includes(booking.status) && Number.isFinite(expiry)) {
      details.push(`Échéance le ${dateTime.format(expiry)} (heure de Paris)`);
    }
    resultDetails.textContent = details.join(' · ');
    resultDetails.hidden = false;
    transferInstructions.textContent = typeof booking.transferInstructions === 'string' ? booking.transferInstructions : '';
    transferInstructions.hidden = !transferInstructions.textContent;
    refresh.hidden = ['confirmed', 'expired', 'cancelled'].includes(booking.status);
    copyReceipt.hidden = !navigator.clipboard?.writeText;
    confirmation.hidden = booking.status !== 'confirmed';
    if (!confirmation.hidden) confirmation.href = `/api/bookings/${encodeURIComponent(reference)}/confirmation`;
  }

  async function loadStatus(reference, checksRemaining = 6) {
    refresh.disabled = true;
    resultError.textContent = '';

    try {
      const booking = await request(`/api/bookings/${encodeURIComponent(reference)}`);
      if (reference !== activeReference) return;
      renderStatus(booking, reference);
      if (booking.status === 'card_pending' && checksRemaining > 0) {
        statusTimer = window.setTimeout(() => loadStatus(reference, checksRemaining - 1), 2500);
      }
    } catch (error) {
      if (reference !== activeReference) return;
      resultError.textContent = error.status === 404 ? 'Cette référence de réservation est introuvable.' :
        'Le statut ne peut pas être vérifié pour le moment. Vous pouvez réessayer.';
    } finally {
      if (reference === activeReference) refresh.disabled = false;
    }
  }

  async function submitBooking(event) {
    event.preventDefault();
    if (submit.disabled) return;
    if (!termsVersion || !acceptsTerms.checked) {
      formError.textContent = 'Acceptez les conditions avant de continuer.';
      acceptsTerms.focus();
      return;
    }
    const data = new FormData(form);
    const week = weeks.get(data.get('weekId'));
    if (!week) {
      formError.textContent = 'Sélectionnez une semaine disponible.';
      weekSelect.focus();
      return;
    }
    const payload = {
      weekId: week.id,
      guests: Number(data.get('guests')),
      name: data.get('name').trim(),
      email: data.get('email').trim().toLowerCase(),
      method: data.get('method'),
      termsVersion,
      expectedTotalCents: week.totalCents,
      expectedDepositCents: week.depositCents,
    };
    if (payload.name.length < 2) {
      formError.textContent = 'Indiquez votre nom complet.';
      form.elements.namedItem('name').focus();
      return;
    }

    formError.textContent = '';
    submit.disabled = true;
    submit.textContent = 'Envoi en cours…';
    try {
      const signature = JSON.stringify(payload);
      if (lastSubmission?.signature !== signature) lastSubmission = { signature, id: crypto.randomUUID() };
      const booking = await request('/api/bookings', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, requestId: lastSubmission.id }),
      });
      if (booking.status === 'checkout' && payload.method === 'card') {
        const checkout = new URL(booking.checkoutUrl);
        const demo = window.location.hostname === '127.0.0.1' && checkout.origin === window.location.origin && checkout.pathname === '/demo/card';
        if ((!demo && checkout.origin !== 'https://checkout.stripe.com') || checkout.username || checkout.password) throw new Error();
        window.location.assign(checkout.href);
        return;
      }
      if (!Object.hasOwn(STATUS, booking.status) || typeof booking.reference !== 'string' || !booking.reference) throw new Error();

      updateUrl(booking.reference);
      showResult(booking.reference, STATUS[booking.status]);
      resultDetails.textContent = `Référence ${booking.reference}`;
      resultDetails.hidden = false;
      resultStatus.focus();
      void loadStatus(booking.reference);
    } catch (error) {
      if (error.status === 409 || error.status === 412) {
        if (error.status === 412) acceptsTerms.checked = false;
        await loadWeeks();
        const needsAcceptance = error.status === 412 || termsVersion !== payload.termsVersion;
        const message = needsAcceptance ?
          'Vérifiez le tarif et les conditions de réservation avant de continuer.' :
          'Les disponibilités ou le tarif ont changé. Vérifiez la semaine souhaitée.';
        if (form.hidden) {
          availability.textContent = message + ' ' + availability.textContent;
        } else {
          formError.textContent = message;
          const reviewTarget = needsAcceptance ? termsText.closest('details').querySelector('summary') : weekSelect;
          reviewTarget.focus();
        }
      } else {
        formError.textContent = error.message && error.status ? error.message : 'L’envoi n’a pas abouti. Réessayez dans quelques instants.';
      }
    } finally {
      submit.disabled = false;
      showSubmitLabel();
    }
  }

  weekSelect.addEventListener('change', showQuote);
  form.addEventListener('change', showSubmitLabel);
  form.addEventListener('submit', submitBooking);
  retry.addEventListener('click', loadWeeks);
  refresh.addEventListener('click', () => {
    window.clearTimeout(statusTimer);
    if (activeReference) void loadStatus(activeReference);
  });
  copyReceipt.addEventListener('click', async () => {
    if (!activeReference) return;
    const url = new URL(window.location.href);
    url.search = '';
    url.searchParams.set('reservation', activeReference);
    url.hash = 'reservation';
    try {
      await navigator.clipboard.writeText(url.href);
      copyNote.textContent = 'Lien de suivi copié.';
    } catch {
      copyNote.textContent = 'Vous pouvez copier le lien depuis la barre d’adresse.';
    }
  });
  back.addEventListener('click', () => {
    window.clearTimeout(statusTimer);
    activeReference = undefined;
    lastSubmission = undefined;
    heading.textContent = 'Réserver la villa';
    result.hidden = true;
    form.reset();
    showSubmitLabel();
    updateUrl();
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    void loadWeeks();
  });

  const reference = new URLSearchParams(window.location.search).get('reservation');
  if (reference) {
    showResult(reference, 'Vérification du statut de votre réservation…');
    void loadStatus(reference);
  } else {
    void loadWeeks();
  }
})();
