'use strict';
// CommonJS startup file for Namecheap cPanel "Setup Node.js App" (Phusion Passenger / LiteSpeed).
// Passenger intercepts http.Server.listen() when started from a CommonJS entry point.

const path = require('node:path');
const { pathToFileURL } = require('node:url');

import(pathToFileURL(path.join(__dirname, 'server.mjs')).href)
  .then((mod) => mod.startServer())
  .catch((err) => {
    console.error('Failed to start Yingrig Sangha server:', err);
    process.exit(1);
  });
