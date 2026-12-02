import { Router } from 'express';
import { config } from '../config.js';

const router = Router();

router.get('/', (req, res) => {
  res.type('text/plain').send(config.author.login);
});

export default router;
