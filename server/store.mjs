const WEEK_FIELDS = `to_char(w.arrival, 'YYYY-MM-DD') AS arrival, to_char(w.arrival + 7, 'YYYY-MM-DD') AS departure,
  w.total_cents, w.deposit_cents, w.enabled,
  (w.enabled AND w.arrival >= timezone('Europe/Paris', clock_timestamp())::date AND NOT EXISTS (
    SELECT 1 FROM villa_bookings b WHERE b.arrival = w.arrival AND (
      b.status IN ('card_pending', 'confirmed')
      OR (b.status = 'transfer_pending' AND b.expires_at > clock_timestamp())
    )
  )) AS available`;

const BOOKING_FIELDS = `b.id, to_char(b.arrival, 'YYYY-MM-DD') AS arrival, to_char(b.arrival + 7, 'YYYY-MM-DD') AS departure,
  b.guests, b.name, b.email, b.method, b.total_cents, b.deposit_cents,
  b.stripe_session_id, b.expires_at, b.created_at, b.policy_version,
  CASE WHEN b.status = 'transfer_pending' AND b.expires_at <= clock_timestamp()
    THEN 'expired' ELSE b.status END AS status`;

export class StoreError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'StoreError';
    this.status = status;
    this.statusCode = status;
  }
}

const mapWeek = ({ arrival, departure, total_cents, deposit_cents, available }) => ({
  id: arrival,
  arrival,
  departure,
  totalCents: total_cents,
  depositCents: deposit_cents,
  currency: 'EUR',
  available,
});

const mapAdminWeek = (row) => ({ ...mapWeek(row), enabled: row.enabled });

const mapBooking = (row) => {
  if (!row?.id) return null;

  return {
    id: row.id,
    reference: row.id,
    weekId: row.arrival,
    arrival: row.arrival,
    departure: row.departure,
    guests: row.guests,
    name: row.name,
    email: row.email,
    method: row.method,
    status: row.status,
    totalCents: row.total_cents,
    depositCents: row.deposit_cents,
    currency: 'EUR',
    sessionId: row.stripe_session_id,
    expiresAt: row.expires_at && row.status !== 'expired' ? new Date(row.expires_at).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString(),
    policyVersion: row.policy_version,
  };
};

export function createStore(db) {
  async function rows(text, params = []) {
    try {
      return (await db.query(text, params)).rows;
    } catch (error) {
      if (['VB400', 'VB404', 'VB409', 'VB429'].includes(error.code)) {
        throw new StoreError(Number(error.code.slice(2)), error.message);
      }
      if (error.code === '23505') {
        throw new StoreError(409, 'Cette semaine ou ce paiement est déjà associé à une réservation.');
      }
      if (['22007', '22008', '22P02', '23502', '23514'].includes(error.code)) {
        throw new StoreError(400, 'Les informations de réservation sont invalides.');
      }
      throw error;
    }
  }

  async function bookingRow(source, params) {
    const [row] = await rows(`SELECT ${BOOKING_FIELDS} FROM ${source} AS b`, params);
    return mapBooking(row);
  }

  function cardChange(id, sessionId, action, amountCents = null, expiresAt = null) {
    return bookingRow('villa_update_card($1, $2, $3, $4, $5)', [id, sessionId, action, amountCents, expiresAt]);
  }

  return {
    async listWeeks() {
      const weeks = await rows(`SELECT ${WEEK_FIELDS} FROM villa_weeks AS w
        WHERE w.enabled AND w.arrival >= timezone('Europe/Paris', clock_timestamp())::date ORDER BY w.arrival`);
      return weeks.map(mapWeek);
    },

    createBooking({ id, weekId, guests, name, email, method, sourceKey = null,
      policyVersion = null, terms = null, privacy = null, expectedTotalCents = null, expectedDepositCents = null }) {
      return bookingRow('villa_create_booking($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)', [
        id, weekId, guests, name.trim(), email.trim().toLowerCase(), method, sourceKey,
        policyVersion, terms, privacy, expectedTotalCents, expectedDepositCents,
      ]);
    },

    async getBooking(id) {
      const [row] = await rows(`SELECT ${BOOKING_FIELDS}, b.terms FROM villa_bookings AS b WHERE b.id = $1`, [id]);
      const booking = mapBooking(row);
      return booking && { ...booking, terms: row.terms };
    },

    setCheckout({ id, sessionId, expiresAt }) {
      return cardChange(id, sessionId, 'attach', null, expiresAt);
    },

    confirmCard({ id, sessionId, amountCents }) {
      return cardChange(id, sessionId, 'confirm', amountCents);
    },

    expireCard({ id, sessionId }) {
      return cardChange(id, sessionId, 'expire');
    },

    async listPendingCards() {
      const bookings = await rows(`SELECT ${BOOKING_FIELDS} FROM villa_bookings AS b
        WHERE b.status = 'card_pending' ORDER BY b.created_at`);
      return bookings.map(mapBooking);
    },

    async listAdmin() {
      const [weeks, bookings] = await Promise.all([
        rows(`SELECT ${WEEK_FIELDS} FROM villa_weeks AS w ORDER BY w.arrival`),
        rows(`SELECT ${BOOKING_FIELDS} FROM villa_bookings AS b ORDER BY b.created_at DESC`),
      ]);
      return { weeks: weeks.map(mapAdminWeek), bookings: bookings.map(mapBooking) };
    },

    async saveWeek({ id, totalCents, depositCents, enabled }) {
      const [row] = await rows(`WITH saved AS (
        INSERT INTO villa_weeks (arrival, total_cents, deposit_cents, enabled) VALUES ($1, $2, $3, $4)
        ON CONFLICT (arrival) DO UPDATE SET total_cents = EXCLUDED.total_cents,
          deposit_cents = EXCLUDED.deposit_cents, enabled = EXCLUDED.enabled
        RETURNING *
      ) SELECT ${WEEK_FIELDS} FROM saved AS w`, [id, totalCents, depositCents, enabled]);
      return mapAdminWeek(row);
    },

    approveTransfer({ id, expiresAt }) {
      return bookingRow('villa_approve_transfer($1, $2)', [id, expiresAt]);
    },

    confirmTransfer(id) {
      return bookingRow('villa_finish_transfer($1, true)', [id]);
    },

    cancelTransfer(id) {
      return bookingRow('villa_finish_transfer($1, false)', [id]);
    },

    cancelConfirmed(id) {
      return bookingRow('villa_cancel_confirmed($1)', [id]);
    },
  };
}
