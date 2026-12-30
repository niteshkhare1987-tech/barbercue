import { serve } from '@hono/node-server';
import { buildApp } from './app.js';
import { readConfig } from './config.js';

// No usage statistics to Mastra, whatever the host's settings say.
process.env.MASTRA_TELEMETRY_DISABLED = '1';

const config = readConfig();
// "::" because Railway's private network uses IPv6.
const server = serve({ fetch: buildApp(config).fetch, port: config.port, hostname: '::' }, () =>
  console.log(JSON.stringify({ at: new Date().toISOString(), msg: 'AI Hub ready', port: config.port })),
);
for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, () => server.close(() => process.exit(0)));
