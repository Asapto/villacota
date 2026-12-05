import pg from 'pg';
import { createApp } from './app.mjs';
import { createStore } from './store.mjs';
import { createStripeCard } from './stripe.mjs';

const {
  NETLIFY_DB_URL, DATABASE_URL, VILLA_PUBLIC_URL, VILLA_ADMIN_TOKEN,
  VILLA_TRANSFER_INSTRUCTIONS, VILLA_BOOKING_TERMS, VILLA_PRIVACY_NOTICE, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET,
} = process.env;

let application;
export function getApplication() {
  if (application) return application;
  const connectionString = NETLIFY_DB_URL || DATABASE_URL;
  if (!connectionString || !VILLA_PUBLIC_URL || !(VILLA_ADMIN_TOKEN?.length >= 32)) {
    throw new Error('Booking environment is incomplete');
  }
  const site = new URL(VILLA_PUBLIC_URL);
  if (site.protocol !== 'https:') throw new Error('Booking requires an HTTPS origin');
  const origin = site.origin;
  const card = STRIPE_SECRET_KEY && STRIPE_WEBHOOK_SECRET
    ? createStripeCard({ secretKey: STRIPE_SECRET_KEY, webhookSecret: STRIPE_WEBHOOK_SECRET })
    : null;
  const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 4000, max: 3 });
  pool.on('error', (error) => console.error('Booking database pool error', error.name));
  application = createApp({
    store: createStore(pool), card, adminToken: VILLA_ADMIN_TOKEN, origin,
    transferInstructions: VILLA_TRANSFER_INSTRUCTIONS, terms: VILLA_BOOKING_TERMS, privacy: VILLA_PRIVACY_NOTICE,
  });
  return application;
}
