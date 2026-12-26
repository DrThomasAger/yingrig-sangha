// Namecheap cPanel Node.js (Phusion Passenger) entrypoint for yingrig.com.
'use strict';

import('./../universal/server.mjs').then(({ createYingrigServer }) => {
  const port = Number(process.env.PORT || 3000);
  const app = createYingrigServer();
  app.startCron();
  app.server.listen(port, () => {
    console.log(`[yingrig.com] Passenger server active on port ${port}`);
  });
}).catch((err) => {
  console.error('[yingrig.com] Failed to boot Passenger server:', err);
  process.exit(1);
});
