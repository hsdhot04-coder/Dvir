import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import pinoHttp from 'pino-http';
import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { apiLimiter } from './middleware/rateLimit.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { accessRouter } from './modules/access/access.routes.js';
import { fleetRouter } from './modules/fleet/fleet.routes.js';
import { inspectRouter } from './modules/inspect/inspect.routes.js';
import { repairRouter } from './modules/repair/repair.routes.js';
import { assetsRouter } from './modules/assets/assets.routes.js';
import { notifyRouter } from './modules/notify/notify.routes.js';
import { adminRouter } from './modules/admin/admin.routes.js';
import { openApiDocument } from './openapi.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", 'https://cdn.jsdelivr.net'],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net'],
          imgSrc: ["'self'", 'data:', 'https:'],
        },
      },
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );

  // The API is token-authenticated (no cookies), so CSRF is not applicable;
  // the origin allowlist still keeps browsers from calling it from elsewhere.
  app.use(
    cors({
      origin: env.WEB_ORIGIN.split(',').map((o) => o.trim()),
      credentials: false,
      maxAge: 600,
    }),
  );

  app.use(express.json({ limit: '1mb' }));
  if (env.NODE_ENV !== 'test') app.use(pinoHttp({ logger }));

  app.get('/health', (_req, res) => {
    res.json({ success: true, data: { status: 'ok', uptime: process.uptime() } });
  });

  // ---- API v1 --------------------------------------------------------
  const v1 = express.Router();
  v1.use(apiLimiter);
  v1.use('/access', accessRouter);
  v1.use('/fleet', fleetRouter);
  v1.use('/inspect', inspectRouter);
  v1.use('/repair', repairRouter);
  v1.use('/assets', assetsRouter);
  v1.use('/notify', notifyRouter);
  v1.use('/admin', adminRouter);
  app.use('/api/v1', v1);

  // ---- Documentation -------------------------------------------------
  app.get('/docs/api.json', (_req, res) => res.json(openApiDocument));
  app.get('/docs/api', (_req, res) => {
    res.type('html').send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>DVIR Fleet API</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui.css"></head>
<body><div id="ui"></div>
<script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
<script>SwaggerUIBundle({url:'/docs/api.json',dom_id:'#ui'});</script>
</body></html>`);
  });

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
