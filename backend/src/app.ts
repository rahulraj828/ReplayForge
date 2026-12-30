import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import healthRoutes from './routes/health.routes';
import endpointsRoutes from './routes/endpoints.routes';
import capturesRoutes from './routes/captures.routes';
import scenariosRoutes from './routes/scenarios.routes';
import runsRoutes from './routes/runs.routes';

const app = express();

app.use(cors());
app.use(express.json({ limit: '5mb' }));

app.get('/', (_req: Request, res: Response) => {
  res.json({
    service: 'ReplayForge API',
    status: 'ok',
    routes: [
      '/api/health',
      '/api/endpoints',
      '/api/captures',
      '/api/scenarios',
      '/api/runs',
      '/api/runs/stats',
    ],
  });
});

app.use('/api/health', healthRoutes);
app.use('/api/endpoints', endpointsRoutes);
app.use('/api/captures', capturesRoutes);
app.use('/api/scenarios', scenariosRoutes);
app.use('/api/runs', runsRoutes);

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Unhandled error:', err.message);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

export default app;
