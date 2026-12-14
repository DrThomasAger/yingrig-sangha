// Yingrig Sangha website, the address of the server.
// ''   the server that serves this page (the Cloudflare Worker serves site and server together)
// null no server yet, the site reads content/site.json and the editor saves in this browser
// 'https://...' a server at another address
// GitHub Pages copies point at the Worker once it is deployed, by setting WORKER_ADDRESS below.
(function () {
  var WORKER_ADDRESS = null; // for example 'https://yingrig-sangha.example.workers.dev'
  var onGitHubPages = /\.github\.io$/.test(location.hostname);
  var onFile = location.protocol === 'file:';
  window.YINGRIG_API = (onGitHubPages || onFile) ? WORKER_ADDRESS : '';
  window.YINGRIG_REPO = { owner: 'DrThomasAger', repo: 'yingrig-sangha', branch: 'main', file: 'site/content/site.json' };
})();
