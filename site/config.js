// Yingrig Sangha website (https://yingrig.com) — server address routing.
// ''          same-origin API (Cloudflare Worker, Namecheap Node.js/Passenger, or Google Cloud Run)
// null        static archival mode (reads content/site.json; editor changes publish via GitHub or local browser)
// 'https://...' external API origin once deployed separately
(function () {
  var WORKER_ADDRESS = null; // e.g. 'https://api.yingrig.com' or 'https://yingrig-sangha.<account>.workers.dev'
  var host = (location.hostname || '').toLowerCase();
  var onGitHubPages = /\.github\.io$/.test(host);
  var onFile = location.protocol === 'file:';
  window.YINGRIG_API = (onGitHubPages || onFile) ? WORKER_ADDRESS : '';
  window.YINGRIG_CANONICAL_DOMAIN = 'https://yingrig.com';
  window.YINGRIG_REPO = { owner: 'DrThomasAger', repo: 'yingrig-sangha', branch: 'main', file: 'site/content/site.json' };
})();
