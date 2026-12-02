import { Router } from 'express';
import { config } from '../config.js';

const router = Router();

router.get('/', (req, res) => {
  res.json({ login: config.author.login, fullName: config.author.fullName });
});

export default router;
