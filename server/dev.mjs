import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from './app.mjs';
import { createStore } from './store.mjs';

const port = Number(process.env.PORT || 4173);
const origin = `http://127.0.0.1:${port}`;
const adminToken = 'demo-villa-cottajolo-reservations';
const db = new PGlite();
await db.exec(await readFile(new URL('migrations/001-bookings.sql', import.meta.url), 'utf8'));
const store = createStore(db);

const arrival = new Date();
arrival.setUTCHours(12, 0, 0, 0);
arrival.setUTCDate(arrival.getUTCDate() + (6 - arrival.getUTCDay() || 7));
for (let index = 0; index < 6; index += 1) {
  const totalCents = 170000 + index * 10000;
  await store.saveWeek({ id: arrival.toISOString().slice(0, 10), totalCents, depositCents: totalCents / 4, enabled: true });
  arrival.setUTCDate(arrival.getUTCDate() + 7);
}

const sessions = new Map();
const card = {
  async checkout(booking, returnUrl) {
    const id = `demo-${booking.id}`;
    if (!sessions.has(id)) {
      sessions.set(id, { id, reference: booking.id, url: `${origin}/demo/card?id=${id}`,
        returnUrl, expiresAt: new Date(Date.now() + 45 * 60 * 1000).toISOString(), status: 'open', paid: false });
    }
    return sessions.get(id);
  },
  async retrieve(id) { return sessions.get(id); },
};
const app = createApp({
  store, card, adminToken, origin,
  transferInstructions: 'Simulation locale. Aucun virement à effectuer.',
  terms: 'Démo locale. Ce calendrier et ses tarifs sont fictifs. Aucune réservation réelle n’est effectuée.',
  privacy: 'Utilisez des coordonnées fictives. Les données de démonstration sont supprimées au redémarrage.',
});
const mime = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', jpg: 'image/jpeg' };

async function localRoute(request) {
  const url = new URL(request.url);
  if (url.pathname.startsWith('/api/')) return app.handle(request, { source: 'local-demo' });
  if (url.pathname === '/demo/card') {
    const session = sessions.get(url.searchParams.get('id'));
    if (!session) return new Response('Simulation inconnue.', { status: 404 });
    if (request.method === 'POST' && session.status === 'open') {
      if ((await request.formData()).get('action') === 'pay') {
        const booking = await store.getBooking(session.reference);
        await store.confirmCard({ id: booking.id, sessionId: session.id, amountCents: booking.depositCents });
        session.status = 'complete';
        session.paid = true;
      } else {
        await store.expireCard({ id: session.reference, sessionId: session.id });
        session.status = 'expired';
      }
      return Response.redirect(session.returnUrl, 303);
    }
    return new Response(`<!doctype html><html lang="fr"><meta charset="utf-8"><title>Simulation carte</title>
      <link rel="stylesheet" href="/styles.css"><main class="section"><h1>Simulation de paiement par carte</h1>
      <p>Aucune transaction réelle. Les dates et les prix sont fictifs.</p>
      <form method="post"><button name="action" value="pay">Simuler l’acompte payé</button>
      <button name="action" value="expire">Simuler l’expiration</button></form></main></html>`,
      { headers: { 'content-type': mime.html, 'cache-control': 'no-store' } });
  }
  const name = url.pathname === '/' ? 'index.html' : url.pathname === '/admin/' ? 'admin/index.html' : url.pathname.slice(1);
  if (!/^(?:index\.html|styles\.css|script\.js|tour\.(?:css|js)|booking\.js|admin\/(?:index\.html|admin\.js)|photos\/[\da-f-]+\.jpg)$/u.test(name)) {
    return new Response('Page inconnue.', { status: 404 });
  }
  try {
    return new Response(await readFile(new URL(`../${name}`, import.meta.url)), {
      headers: { 'content-type': mime[name.split('.').at(-1)], 'referrer-policy': 'no-referrer' },
    });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return new Response('Fichier introuvable.', { status: 404 });
  }
}

createServer(async (req, res) => {
  try {
    const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Readable.toWeb(req);
    const response = await localRoute(new Request(new URL(req.url, origin), {
      method: req.method, headers: req.headers, body, ...(body ? { duplex: 'half' } : {}),
    }));
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (req.method === 'HEAD' || !response.body) res.end();
    else Readable.fromWeb(response.body).pipe(res);
  } catch (error) {
    console.error(error.name, error.message);
    res.writeHead(500).end('Erreur de simulation.');
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`Démo locale, données fictives : ${origin}`);
  console.log(`Administration : ${origin}/admin/ · jeton de démonstration : ${adminToken}`);
});
