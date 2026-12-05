import { getApplication } from '../../server/netlify.mjs';

export const config = { path: '/api/*' };

export default async function (request, context) {
  try {
    return await getApplication().handle(request, { source: context.ip });
  } catch (error) {
    console.error('Booking API unavailable', error.name);
    return Response.json({ message: 'Le service de réservation est momentanément indisponible.' }, {
      status: 503, headers: { 'cache-control': 'no-store' },
    });
  }
}
