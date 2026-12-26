// One-shot scheduled campaign runner for Namecheap cPanel Cron Jobs (every 5 minutes).
// Example cPanel cron command:
//   */5 * * * * /home/<user>/nodevenv/yingrig-app/22/bin/node /home/<user>/yingrig-app/hosting/namecheap/cron.mjs

import worker from '../../worker/src/index.js';
import { buildEnv } from './server.mjs';

const env = await buildEnv();
try {
  const ctx = { waitUntil: (p) => Promise.resolve(p), passThroughOnException() {} };
  await worker.scheduled({ cron: '*/5 * * * *' }, env, ctx);
} finally {
  env.DB.close();
}
