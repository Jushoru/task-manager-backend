import express from 'express';
import { config } from './config.js';
import { requireAuth } from './middleware/auth.js';
import { errorHandler } from './middleware/errorHandler.js';
import loginRouter from './routes/login.js';
import authorRouter from './routes/author.js';
import tasksRouter from './routes/tasks.js';

export const app = express();

app.use(express.json());

if (config.corsOrigins.length > 0) {
  app.use((req, res, next) => {
    const origin = req.get('origin');
    if (origin && config.corsOrigins.includes(origin)) {
      res.set('Access-Control-Allow-Origin', origin);
      res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
}

app.use('/login', loginRouter);
app.use('/api/author', requireAuth, authorRouter);
app.use('/api/tasks', requireAuth, tasksRouter);

if (config.staticDir) {
  app.use(express.static(config.staticDir));
}

app.use(errorHandler);
