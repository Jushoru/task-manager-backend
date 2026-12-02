import { app } from './app.js';
import { config } from './config.js';

app.listen(config.port, () => {
  console.log(`task-manager-backend listening on port ${config.port}`);
});
