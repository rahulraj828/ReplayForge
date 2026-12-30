import dotenv from 'dotenv';
dotenv.config();

import app from './app';
import { startScheduler } from './utils/scheduler';

const PORT = Number(process.env.PORT || 5000);
app.listen(PORT, () => {
  console.log(`ReplayForge backend running on http://localhost:${PORT}`);
  startScheduler();
});