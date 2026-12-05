import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const day = /^\d{4}-\d{2}-\d{2}$/;
const hour = 60 * 60 * 1000;
const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function authorize(request, secret) {
  const supplied = request.headers.get('authorization')?.replace(/^Bearer /u, '') || '';
  const digest = (value) => createHash('sha256').update(value).digest();
  if (!secret || !timingSafeEqual(digest(supplied), digest(secret))) {
    throw new RequestError(401, 'Accès administrateur requis.');
  }
}

async function bodyOf(request) {
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
    throw new RequestError(415, 'Les données doivent être au format JSON.');
  }
  const text = await request.text();
  if (text.length > 4096) throw new RequestError(413, 'La demande est trop longue.');
  try {
    const body = JSON.parse(text);
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {
    // Both malformed JSON and a non-object body get the same response.
  }
  throw new RequestError(400, 'La demande est illisible.');
}

function bookingFields(body) {
  const { requestId, weekId, guests, method } = body;
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (typeof requestId !== 'string' || !uuid.test(requestId) || typeof weekId !== 'string' || !day.test(weekId)) {
    throw new RequestError(400, 'Sélectionnez une semaine disponible.');
  }
  if (!Number.isInteger(guests) || guests < 1 || guests > 10 || !['card', 'transfer'].includes(method)) {
    throw new RequestError(400, 'Vérifiez le nombre de voyageurs et le moyen de paiement.');
  }
  if (name.length < 2 || name.length > 100 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)) {
    throw new RequestError(400, 'Vérifiez votre nom et votre adresse e-mail.');
  }
  const { expectedTotalCents, expectedDepositCents } = body;
  if (!Number.isSafeInteger(expectedTotalCents) || !Number.isSafeInteger(expectedDepositCents)
      || expectedDepositCents <= 0 || expectedTotalCents < expectedDepositCents) {
    throw new RequestError(400, 'Vérifiez le prix et l’acompte avant de poursuivre.');
  }
  return { id: requestId.toLowerCase(), weekId, guests, method, name, email, expectedTotalCents, expectedDepositCents };
}

function publicBooking(booking, transferInstructions) {
  const { id, status, method, arrival, departure, totalCents, depositCents, currency, expiresAt } = booking;
  return {
    reference: id, status, method, arrival, departure, totalCents, depositCents, currency, expiresAt,
    ...(status === 'transfer_pending' && transferInstructions ? { transferInstructions } : {}),
  };
}

function confirmationFile(booking) {
  if (booking.status !== 'confirmed') throw new RequestError(409, 'La réservation est en attente de confirmation.');
  const formatMoney = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
  const money = (cents) => formatMoney.format(cents / 100);
  const text = [
    'VILLA COTTAJOLO · CONFIRMATION DE RÉSERVATION',
    `Référence ${booking.id}`,
    `Séjour du ${booking.arrival} au ${booking.departure} · ${booking.guests} voyageur(s)`,
    `Prix total ${money(booking.totalCents)}`,
    `Acompte reçu ${money(booking.depositCents)} par ${booking.method === 'card' ? 'carte' : 'virement'}`,
    `Solde restant ${money(booking.totalCents - booking.depositCents)}`,
    '', 'Conditions de réservation acceptées', booking.terms || '',
  ].join('\n');
  return new Response(text, { headers: {
    'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store',
    'Content-Disposition': 'attachment; filename="confirmation-villa-cottajolo.txt"',
  } });
}

export function createApp({ store, card, adminToken, origin, transferInstructions = '', terms = '', privacy = '' }) {
  const policies = terms.trim() && privacy.trim() ? {
    terms, privacy, version: createHash('sha256').update(JSON.stringify([terms, privacy])).digest('hex'),
  } : null;
  async function applyCardSession(session) {
    const id = session.reference;
    if (!uuid.test(id || '') || session.currency !== 'eur') return;
    if (session.status === 'complete' && session.paid) {
      await store.confirmCard({ id, sessionId: session.id, amountCents: session.amountCents });
    } else if (session.status === 'expired') {
      await store.expireCard({ id, sessionId: session.id });
    }
  }

  async function startBooking(request, source) {
    const body = await bodyOf(request);
    const fields = bookingFields(body);
    if (!policies) throw new RequestError(503, 'La réservation en ligne est momentanément indisponible.');
    if (body.termsVersion !== policies.version) throw new RequestError(412, 'Les conditions ont changé. Vérifiez-les avant de poursuivre.');
    if (fields.method === 'card' && !card) throw new RequestError(503, 'Le paiement par carte est momentanément indisponible.');
    if (fields.method === 'transfer' && !transferInstructions) throw new RequestError(503, 'La réservation par virement est momentanément indisponible.');
    const sourceKey = source && adminToken ? createHmac('sha256', adminToken).update(source).digest('hex') : null;
    const booking = await store.createBooking({
      ...fields, sourceKey, policyVersion: policies.version, terms: policies.terms, privacy: policies.privacy,
    });
    if (booking.status !== 'card_pending') return json(publicBooking(booking, transferInstructions), 201);

    try {
      const returnUrl = new URL('/', origin);
      returnUrl.searchParams.set('reservation', booking.id);
      returnUrl.hash = 'reservation';
      const session = booking.sessionId ? await card.retrieve(booking.sessionId) : await card.checkout(booking, returnUrl.href);
      if (session.status !== 'open') {
        await applyCardSession(session);
        return json(publicBooking(await store.getBooking(booking.id), transferInstructions));
      }
      if (!session.url) throw new Error('Stripe session URL missing');
      await store.setCheckout({ id: booking.id, sessionId: session.id, expiresAt: session.expiresAt });
      return json({ status: 'checkout', checkoutUrl: session.url, reference: booking.id }, 201);
    } catch (error) {
      if (error.status === 409) throw error;
      throw new RequestError(503, 'Le paiement n’a pas pu être ouvert. Réessayez avec la même demande.');
    }
  }

  async function admin(request) {
    authorize(request, adminToken);
    if (request.method === 'GET') return json(await store.listAdmin());
    if (request.method !== 'POST') return json({ message: 'Méthode non autorisée.' }, 405);
    const body = await bodyOf(request);
    if (body.action === 'saveWeek') {
      if (typeof body.id !== 'string' || !day.test(body.id) || !Number.isInteger(body.totalCents)
          || !Number.isInteger(body.depositCents) || typeof body.enabled !== 'boolean') {
        throw new RequestError(400, 'Vérifie la date, le prix et l’acompte.');
      }
      await store.saveWeek(body);
    } else {
      if (typeof body.id !== 'string' || !uuid.test(body.id)) throw new RequestError(400, 'Référence de réservation invalide.');
      switch (body.action) {
        case 'approveTransfer': {
          if (!transferInstructions) throw new RequestError(503, 'Les instructions de virement doivent être configurées.');
          const expiresAt = body.expiresAt ?? new Date(Date.now() + 48 * hour).toISOString();
          if (typeof expiresAt !== 'string' || !Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= Date.now()) {
            throw new RequestError(400, 'Choisis une échéance de paiement dans le futur.');
          }
          await store.approveTransfer({ id: body.id, expiresAt });
          break;
        }
        case 'confirmTransfer': await store.confirmTransfer(body.id); break;
        case 'cancelTransfer': await store.cancelTransfer(body.id); break;
        case 'cancelConfirmed': await store.cancelConfirmed(body.id); break;
        default: throw new RequestError(400, 'Action inconnue.');
      }
    }
    return json({ ok: true });
  }

  async function handle(request, { source } = {}) {
    const path = new URL(request.url).pathname;
    const method = request.method;
    try {
      if (method === 'POST' && path === '/api/stripe/webhook') {
        if (!card) throw new RequestError(503, 'Paiement désactivé.');
        const session = await card.webhook(request);
        if (session) await applyCardSession(session);
        return json({ ok: true });
      }
      if (method === 'POST' && request.headers.has('origin') && request.headers.get('origin') !== origin) {
        throw new RequestError(403, 'Origine de la demande non autorisée.');
      }
      if (method === 'GET' && path === '/api/availability') {
        return json({
          weeks: await store.listWeeks(), policies,
          methods: { card: Boolean(card && policies), transfer: Boolean(transferInstructions && policies) },
        });
      }
      if (method === 'POST' && path === '/api/bookings') {
        return await startBooking(request, source);
      }
      const [, reference, confirmation] = path.match(/^\/api\/bookings\/([^/]+)(\/confirmation)?$/u) || [];
      if (method === 'GET' && reference && uuid.test(reference)) {
        const booking = await store.getBooking(reference);
        if (booking) return confirmation ? confirmationFile(booking) : json(publicBooking(booking, transferInstructions));
      }
      if (path === '/api/admin') return await admin(request);
      return json({ message: 'Cette page de réservation est introuvable.' }, 404);
    } catch (error) {
      if (Number.isInteger(error.status) && error.status >= 400 && error.status <= 599) {
        return json({ message: error.message }, error.status);
      }
      console.error('Booking request failed', path.startsWith('/api/bookings/') ? '/api/bookings/:reference' : path, error.name);
      return json({ message: 'Le service de réservation est momentanément indisponible.' }, 503);
    }
  }

  async function reconcileCardHolds() {
    if (!card) return;
    for (const booking of await store.listPendingCards()) {
      try {
        const session = booking.sessionId ? await card.retrieve(booking.sessionId) : await card.findStaleSession(booking);
        if (session === undefined) continue;
        if (session === null) await store.expireCard({ id: booking.id, sessionId: null });
        else await applyCardSession(session);
      } catch (error) {
        console.error('Card reconciliation failed', error.name);
      }
    }
  }

  return { handle, reconcileCardHolds };
}
