import express, { Request, Response } from 'express';
import cors from 'cors';

const app = express();
app.use(cors());
app.use(express.json());

let bugMode = true;
let flakyCounter = 0;

app.get('/health', (_req: Request, res: Response) => {
  res.json({ service: 'Mock Target API', status: 'ok', bugMode });
});

app.get('/admin/bug-mode', (_req: Request, res: Response) => {
  res.json({ bugMode, flakyCounter });
});

app.post('/admin/bug-mode', (req: Request, res: Response) => {
  bugMode = Boolean(req.body?.enabled);
  res.json({ message: `Bug mode set to ${bugMode}`, bugMode });
});

// Demonstrates sensitive-data redaction + reproducible 500 bug
app.post('/api/orders', (req: Request, res: Response): void => {
  const correlationId = req.headers['x-correlation-id'] ?? null;
  const item = String(req.body?.item ?? 'Unknown Item');
  const quantity = Number(req.body?.quantity ?? 1);
  const amount = Number(req.body?.amount ?? 0);
  const simulateHeader = String(req.headers['x-simulate-bug'] ?? '').toLowerCase() === 'true';

  if (bugMode && (amount > 1000 || quantity <= 0 || simulateHeader)) {
    res.status(500).json({
      error: 'Internal Server Error',
      detail: 'discountCalculator returned undefined for high-value or invalid order',
      correlationId,
      bugMode,
    });
    return;
  }

  res.status(201).json({
    orderId: `ORD-${Date.now()}`,
    item,
    quantity,
    amount,
    totalPrice: amount * quantity,
    status: 'CONFIRMED',
    authReceived: Boolean(req.headers.authorization),
    correlationId,
  });
});

// Intermittent 503 failure every 2nd request when bugMode is ON
app.get('/api/orders/flaky', (req: Request, res: Response): void => {
  flakyCounter += 1;
  const correlationId = req.headers['x-correlation-id'] ?? null;

  if (bugMode && flakyCounter % 2 === 0) {
    res.status(503).json({
      error: 'Service Temporarily Unavailable',
      attempt: flakyCounter,
      correlationId,
    });
    return;
  }

  res.json({
    status: 'ok',
    attempt: flakyCounter,
    orders: [{ id: 1, status: 'SHIPPED' }],
    correlationId,
  });
});

// Schema drift example (useful for Step 3 JSON diff & assertions)
app.get('/api/schema-drift', (_req: Request, res: Response) => {
  if (bugMode) {
    res.json({ id: 101, total_price: 499 });
    return;
  }
  res.json({ id: 101, totalPrice: 499, currency: 'INR' });
});

// Slow endpoint for testing timeout capture
app.get('/api/slow', async (req: Request, res: Response) => {
  const requested = Number(req.query.delay ?? 3500);
  const delayMs = Number.isFinite(requested) ? Math.min(Math.max(requested, 0), 10000) : 3500;
  await new Promise((resolve) => setTimeout(resolve, delayMs));
  res.json({ status: 'ok', delayedMs: delayMs });
});

const PORT = Number(process.env.MOCK_PORT || 5001);
app.listen(PORT, () => {
  console.log(`Sample Buggy Target API running on http://localhost:${PORT} (bugMode=${bugMode})`);
});
