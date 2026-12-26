// Namecheap cPanel Cron helper: runs scheduled email campaigns + verified SQLite hot backup.
// Schedule in cPanel Cron Jobs every 5 minutes: node ~/yingrig-sangha/hosting/namecheap/cron.mjs
import { createYingrigServer } from '../universal/server.mjs';

const app = createYingrigServer();
try {
  await app.runScheduled();
  if (process.argv.includes('--backup')) {
    const res = app.runLocalBackup('cron');
    console.log('BACKUP_OK', JSON.stringify(res));
  }
} finally {
  await app.close();
}
