import Stripe from 'stripe';

const minute = 60 * 1000;
const checkoutLifetime = 45 * minute;

function normalized(session) {
  return {
    id: session.id,
    reference: session.metadata?.villa_booking,
    amountCents: session.amount_total,
    currency: session.currency,
    status: session.status,
    paid: session.payment_status === 'paid',
    url: session.url,
    expiresAt: new Date(session.expires_at * 1000).toISOString(),
  };
}

export function createStripeCard({ secretKey, webhookSecret }) {
  const stripe = new Stripe(secretKey, { maxNetworkRetries: 1, timeout: 8000 });
  async function checkout(booking, returnUrl) {
    // Keep the entire request stable when recovering a lost Stripe response.
    const expiresAt = Math.floor((Date.parse(booking.createdAt) + checkoutLifetime) / 1000);
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      payment_method_types: ['card'],
      customer_email: booking.email,
      payment_intent_data: { receipt_email: booking.email },
      client_reference_id: booking.id,
      metadata: { villa_booking: booking.id },
      line_items: [{
        price_data: {
          currency: 'eur',
          product_data: { name: `Acompte Villa Cottajolo · ${booking.arrival} au ${booking.departure}` },
          unit_amount: booking.depositCents,
        },
        quantity: 1,
      }],
      success_url: returnUrl,
      cancel_url: returnUrl,
      expires_at: expiresAt,
    }, { idempotencyKey: `villa-checkout-${booking.id}` });
    return normalized(session);
  }

  async function webhook(request) {
    let event;
    try {
      event = stripe.webhooks.constructEvent(await request.text(), request.headers.get('stripe-signature') || '', webhookSecret);
    } catch {
      throw Object.assign(new Error('Signature de paiement invalide.'), { status: 400 });
    }
    if (!['checkout.session.completed', 'checkout.session.expired'].includes(event.type)) return undefined;
    return normalized(event.data.object);
  }

  async function findStaleSession(booking) {
    const created = Date.parse(booking.createdAt);
    const cutoff = created + checkoutLifetime;
    if (Date.now() < cutoff + 5 * minute) return undefined;
    // A session with our fixed expiry can no longer be created after the cutoff.
    // If create timed out, search Stripe before releasing the dates.
    const sessions = stripe.checkout.sessions.list({
      created: { gte: Math.floor((created - minute) / 1000), lte: Math.ceil(cutoff / 1000) },
      limit: 100,
    });
    for await (const session of sessions) {
      if (session.metadata?.villa_booking === booking.id) return normalized(session);
    }
    return null;
  }

  return {
    checkout,
    retrieve: async (id) => normalized(await stripe.checkout.sessions.retrieve(id)),
    webhook,
    findStaleSession,
  };
}
