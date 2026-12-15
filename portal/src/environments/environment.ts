export const environment = {
  production: true,
  // Same-site path: Caddy serves the portal and forwards /api and
  // /socket.io to the API on the same address, so one build works on any
  // domain (test site, live site, a bank's own server) and no CORS is needed.
  apiUrl: '/api/v1',
};
