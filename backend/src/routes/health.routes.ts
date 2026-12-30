import { Router, Request, Response } from 'express';
import { pool } from '../config/db';

const router = Router();

router.get('/', async (_req: Request, res: Response) => {
  try {
    const result = await pool.query('SELECT NOW() AS server_time');
    res.json({
      status: 'ok',
      service: 'ReplayForge API',
      dbConnected: true,
      serverTime: result.rows[0].server_time,
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      dbConnected: false,
      message: error instanceof Error ? error.message : 'Database connection failed',
    });
  }
});

export default router;
