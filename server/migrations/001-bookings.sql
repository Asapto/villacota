BEGIN;

CREATE TABLE IF NOT EXISTS villa_weeks (
  arrival date PRIMARY KEY CHECK (extract(isodow from arrival) = 6),
  total_cents integer NOT NULL CHECK (total_cents > 0),
  deposit_cents integer NOT NULL CHECK (deposit_cents > 0 AND deposit_cents <= total_cents),
  enabled boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS villa_bookings (
  id uuid PRIMARY KEY,
  arrival date NOT NULL REFERENCES villa_weeks (arrival),
  guests integer NOT NULL CHECK (guests BETWEEN 1 AND 10),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  email text NOT NULL CHECK (char_length(email) BETWEEN 1 AND 254),
  method text NOT NULL,
  status text NOT NULL,
  total_cents integer NOT NULL CHECK (total_cents > 0),
  deposit_cents integer NOT NULL CHECK (deposit_cents > 0 AND deposit_cents <= total_cents),
  stripe_session_id text UNIQUE,
  expires_at timestamptz,
  source_key text CHECK (char_length(source_key) <= 128),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT villa_bookings_stripe_method_check CHECK (stripe_session_id IS NULL OR method = 'card'),
  CONSTRAINT villa_bookings_transfer_expiry_check CHECK (status <> 'transfer_pending' OR expires_at IS NOT NULL)
);

-- Retain bookings from the initial schema while replacing its unnamed state constraint.
ALTER TABLE villa_bookings
  ADD COLUMN IF NOT EXISTS policy_version text,
  ADD COLUMN IF NOT EXISTS terms text,
  ADD COLUMN IF NOT EXISTS privacy text,
  DROP CONSTRAINT IF EXISTS villa_bookings_check1,
  DROP CONSTRAINT IF EXISTS villa_bookings_status_for_method,
  ADD CONSTRAINT villa_bookings_status_for_method CHECK (
    (method = 'card' AND status IN ('card_pending', 'confirmed', 'expired', 'cancelled'))
    OR (method = 'transfer' AND status IN ('requested', 'transfer_pending', 'confirmed', 'expired', 'cancelled'))
  );

-- A single week can be held by just one payment route at a time.
CREATE UNIQUE INDEX IF NOT EXISTS villa_one_active_booking
  ON villa_bookings (arrival) WHERE status IN ('card_pending', 'transfer_pending', 'confirmed');

CREATE INDEX IF NOT EXISTS villa_booking_source_activity ON villa_bookings (source_key, created_at);

DROP FUNCTION IF EXISTS villa_create_booking(uuid, date, integer, text, text, text, text);
DROP FUNCTION IF EXISTS villa_create_booking(uuid, date, integer, text, text, text, text, text, text, text);

CREATE OR REPLACE FUNCTION villa_create_booking(
  p_id uuid, p_arrival date, p_guests integer, p_name text, p_email text, p_method text, p_source_key text,
  p_policy_version text, p_terms text, p_privacy text, p_expected_total integer, p_expected_deposit integer
) RETURNS villa_bookings LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  booking villa_bookings%ROWTYPE;
  week villa_weeks%ROWTYPE;
BEGIN
  -- Serialize retries even if the same request ID is reused with a different week.
  PERFORM pg_advisory_xact_lock(hashtextextended('villa-booking:' || p_id::text, 0));
  SELECT * INTO booking FROM villa_bookings WHERE id = p_id;
  IF FOUND THEN
    IF ROW(booking.arrival, booking.guests, booking.name, booking.email, booking.method) IS DISTINCT FROM
       ROW(p_arrival, p_guests, p_name, p_email, p_method) THEN
      RAISE EXCEPTION USING ERRCODE = 'VB409', MESSAGE = 'Cette référence correspond à une autre demande.';
    END IF;
    IF (p_expected_total IS NOT NULL AND p_expected_total <> booking.total_cents)
       OR (p_expected_deposit IS NOT NULL AND p_expected_deposit <> booking.deposit_cents) THEN
      RAISE EXCEPTION USING ERRCODE = 'VB409', MESSAGE = 'Le tarif ne correspond pas à cette demande.';
    END IF;
    RETURN booking;
  END IF;

  IF p_source_key IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('villa-source:' || p_source_key, 0));
    IF (SELECT count(*) FROM villa_bookings
        WHERE source_key = p_source_key AND created_at >= clock_timestamp() - interval '15 minutes') >= 4 THEN
      RAISE EXCEPTION USING ERRCODE = 'VB429', MESSAGE = 'Trop de tentatives. Réessaie dans quelques minutes.';
    END IF;
  END IF;

  -- Serialize all changes to hold ownership for this week.
  SELECT * INTO week FROM villa_weeks WHERE arrival = p_arrival FOR UPDATE;
  IF NOT FOUND OR NOT week.enabled OR p_arrival < timezone('Europe/Paris', clock_timestamp())::date THEN
    RAISE EXCEPTION USING ERRCODE = 'VB409', MESSAGE = 'Cette semaine n’est plus disponible.';
  END IF;
  IF (p_expected_total IS NOT NULL AND p_expected_total <> week.total_cents)
     OR (p_expected_deposit IS NOT NULL AND p_expected_deposit <> week.deposit_cents) THEN
    RAISE EXCEPTION USING ERRCODE = 'VB409', MESSAGE = 'Le tarif de cette semaine a changé. Vérifie le nouveau prix avant de réserver.';
  END IF;

  UPDATE villa_bookings SET status = 'expired', expires_at = NULL
  WHERE arrival = p_arrival AND status = 'transfer_pending' AND expires_at <= clock_timestamp();
  IF EXISTS (SELECT 1 FROM villa_bookings WHERE arrival = p_arrival
      AND status IN ('card_pending', 'transfer_pending', 'confirmed')) THEN
    RAISE EXCEPTION USING ERRCODE = 'VB409', MESSAGE = 'Cette semaine n’est plus disponible.';
  END IF;

  INSERT INTO villa_bookings (id, arrival, guests, name, email, method, status, total_cents, deposit_cents, source_key,
    policy_version, terms, privacy)
  VALUES (p_id, p_arrival, p_guests, p_name, p_email, p_method,
    CASE p_method WHEN 'card' THEN 'card_pending' ELSE 'requested' END,
    week.total_cents, week.deposit_cents, p_source_key, p_policy_version, p_terms, p_privacy)
  RETURNING * INTO booking;
  RETURN booking;
END;
$$;

CREATE OR REPLACE FUNCTION villa_approve_transfer(p_id uuid, p_expires_at timestamptz)
RETURNS villa_bookings LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  booking villa_bookings%ROWTYPE;
  week villa_weeks%ROWTYPE;
BEGIN
  SELECT * INTO booking FROM villa_bookings WHERE id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'VB404', MESSAGE = 'Réservation introuvable.';
  END IF;
  SELECT * INTO week FROM villa_weeks WHERE arrival = booking.arrival FOR UPDATE;
  SELECT * INTO booking FROM villa_bookings WHERE id = p_id FOR UPDATE;

  IF booking.status = 'transfer_pending' AND booking.expires_at > clock_timestamp() THEN
    RETURN booking;
  END IF;
  IF booking.status <> 'requested' OR booking.method <> 'transfer' THEN
    RAISE EXCEPTION USING ERRCODE = 'VB409', MESSAGE = 'Cette demande ne peut plus être acceptée.';
  END IF;
  IF NOT week.enabled OR week.arrival < timezone('Europe/Paris', clock_timestamp())::date THEN
    RAISE EXCEPTION USING ERRCODE = 'VB409', MESSAGE = 'Cette semaine n’est plus ouverte à la réservation.';
  END IF;
  IF p_expires_at IS NULL OR p_expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION USING ERRCODE = 'VB400', MESSAGE = 'La date limite du virement doit être dans le futur.';
  END IF;

  UPDATE villa_bookings SET status = 'expired', expires_at = NULL
  WHERE arrival = week.arrival AND status = 'transfer_pending' AND expires_at <= clock_timestamp();
  IF EXISTS (SELECT 1 FROM villa_bookings WHERE arrival = week.arrival
      AND status IN ('card_pending', 'transfer_pending', 'confirmed')) THEN
    RAISE EXCEPTION USING ERRCODE = 'VB409', MESSAGE = 'Cette semaine est déjà réservée ou en cours de paiement.';
  END IF;

  UPDATE villa_bookings SET status = 'transfer_pending', expires_at = p_expires_at
  WHERE id = p_id RETURNING * INTO booking;
  RETURN booking;
END;
$$;

CREATE OR REPLACE FUNCTION villa_finish_transfer(p_id uuid, p_confirm boolean)
RETURNS villa_bookings LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  booking villa_bookings%ROWTYPE;
BEGIN
  SELECT * INTO booking FROM villa_bookings WHERE id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'VB404', MESSAGE = 'Réservation introuvable.';
  END IF;
  PERFORM 1 FROM villa_weeks WHERE arrival = booking.arrival FOR UPDATE;
  SELECT * INTO booking FROM villa_bookings WHERE id = p_id FOR UPDATE;

  IF booking.method <> 'transfer' THEN
    RAISE EXCEPTION USING ERRCODE = 'VB409', MESSAGE = 'Cette réservation utilise le paiement par carte.';
  END IF;
  IF p_confirm THEN
    IF booking.status = 'confirmed' THEN RETURN booking; END IF;
    IF booking.status <> 'transfer_pending' OR booking.expires_at <= clock_timestamp() THEN
      RAISE EXCEPTION USING ERRCODE = 'VB409', MESSAGE = 'Le délai du virement est dépassé ou la demande n’est pas acceptée.';
    END IF;
  ELSE
    IF booking.status IN ('cancelled', 'expired') THEN RETURN booking; END IF;
    IF booking.status NOT IN ('requested', 'transfer_pending') THEN
      RAISE EXCEPTION USING ERRCODE = 'VB409', MESSAGE = 'Cette demande ne peut plus être annulée ici.';
    END IF;
  END IF;

  UPDATE villa_bookings SET status = CASE WHEN p_confirm THEN 'confirmed' ELSE 'cancelled' END, expires_at = NULL
  WHERE id = p_id RETURNING * INTO booking;
  RETURN booking;
END;
$$;

CREATE OR REPLACE FUNCTION villa_cancel_confirmed(p_id uuid)
RETURNS villa_bookings LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  booking villa_bookings%ROWTYPE;
BEGIN
  SELECT * INTO booking FROM villa_bookings WHERE id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'VB404', MESSAGE = 'Réservation introuvable.';
  END IF;
  PERFORM 1 FROM villa_weeks WHERE arrival = booking.arrival FOR UPDATE;
  SELECT * INTO booking FROM villa_bookings WHERE id = p_id FOR UPDATE;

  IF booking.status = 'cancelled' THEN RETURN booking; END IF;
  IF booking.status <> 'confirmed' THEN
    RAISE EXCEPTION USING ERRCODE = 'VB409', MESSAGE = 'Cette réservation n’est pas confirmée.';
  END IF;

  UPDATE villa_bookings SET status = 'cancelled', expires_at = NULL
  WHERE id = p_id RETURNING * INTO booking;
  RETURN booking;
END;
$$;

CREATE OR REPLACE FUNCTION villa_update_card(
  p_id uuid, p_session text, p_action text, p_amount integer, p_expires_at timestamptz
) RETURNS villa_bookings LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  booking villa_bookings%ROWTYPE;
BEGIN
  SELECT * INTO booking FROM villa_bookings WHERE id = p_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  PERFORM 1 FROM villa_weeks WHERE arrival = booking.arrival FOR UPDATE;
  SELECT * INTO booking FROM villa_bookings WHERE id = p_id FOR UPDATE;

  IF booking.method <> 'card' THEN
    RAISE EXCEPTION USING ERRCODE = 'VB409', MESSAGE = 'Cette réservation utilise le virement.';
  END IF;
  IF p_session IS NULL AND p_action = 'expire' THEN
    -- Reconciliation proved there was no session. A concurrent attachment takes precedence.
    IF booking.status <> 'card_pending' OR booking.stripe_session_id IS NOT NULL THEN RETURN booking; END IF;
  ELSIF p_session IS NULL OR length(p_session) = 0
     OR (booking.stripe_session_id IS NOT NULL AND booking.stripe_session_id <> p_session) THEN
    RAISE EXCEPTION USING ERRCODE = 'VB409', MESSAGE = 'La session de paiement ne correspond pas à cette réservation.';
  END IF;

  CASE p_action
    WHEN 'attach' THEN
      IF booking.status <> 'card_pending' OR booking.stripe_session_id = p_session THEN RETURN booking; END IF;
      UPDATE villa_bookings SET stripe_session_id = p_session, expires_at = p_expires_at
      WHERE id = p_id RETURNING * INTO booking;
    WHEN 'confirm' THEN
      IF p_amount IS DISTINCT FROM booking.deposit_cents THEN
        RAISE EXCEPTION USING ERRCODE = 'VB409', MESSAGE = 'Le montant payé ne correspond pas à l’acompte.';
      END IF;
      IF booking.status IN ('confirmed', 'cancelled') THEN RETURN booking; END IF;
      IF booking.status <> 'card_pending' THEN
        RAISE EXCEPTION USING ERRCODE = 'VB409', MESSAGE = 'Ce paiement ne peut pas confirmer une réservation expirée.';
      END IF;
      UPDATE villa_bookings SET status = 'confirmed', stripe_session_id = p_session, expires_at = NULL
      WHERE id = p_id RETURNING * INTO booking;
    WHEN 'expire' THEN
      IF booking.status <> 'card_pending' THEN RETURN booking; END IF;
      UPDATE villa_bookings SET status = 'expired', stripe_session_id = p_session, expires_at = NULL
      WHERE id = p_id RETURNING * INTO booking;
    ELSE
      RAISE EXCEPTION USING ERRCODE = 'VB400', MESSAGE = 'Action de paiement inconnue.';
  END CASE;
  RETURN booking;
END;
$$;

COMMIT;
