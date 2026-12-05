import { getApplication } from '../../server/netlify.mjs';

export const config = { schedule: '*/5 * * * *' };

export default async function () {
  await getApplication().reconcileCardHolds();
  return new Response(null, { status: 204 });
}
