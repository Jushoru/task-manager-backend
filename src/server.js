import { app } from './app.js';
import { config } from './config.js';

app.listen(config.port, config.host, () => {
  console.log(`task-manager-backend listening on ${config.host ?? '*'}:${config.port}`);
});
