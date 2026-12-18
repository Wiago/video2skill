import { existsSync } from 'node:fs';
import cors from 'cors';
import express from 'express';
import { PATHS } from './config.js';
import { logger } from './logger.js';
import { router } from './api/routes.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use('/api', router);

// Em produção o start.ps1 constrói o frontend e este servidor entrega tudo na porta 3000.
if (existsSync(PATHS.frontendDist)) {
  app.use(express.static(PATHS.frontendDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(`${PATHS.frontendDist}/index.html`);
  });
}

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';
app.listen(port, host, () => {
  logger.info(`Video2Skill ouvindo em http://${host}:${port}`);
});
