import express, { Request, Response } from 'express';
import cors from 'cors';

const app = express();
app.use(cors());
app.use(express.json());

let bugMode = true;
let flakyCounter = 0;
const ordersStore = new Map<string, Record<string, unknown>>();

app.get('/health', (_req: Request, res: Response) => {
  res.json({ service: 'Mock Target API', status: 'ok', bugMode });
});

app.get('/admin/bug-mode', (_req: Request, res: Response) => {
  res.json({ bugMode, flakyCounter, storedOrders: ordersStore.size });
});

app.post('/admin/bug-mode', (req: Request, res: Response) => {
  bugMode = Boolean(req.body?.enabled);
  res.json({ message: `Bug mode set to ${bugMode}`, bugMode });
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  const email = String(req.body?.email ?? 'demo@replayforge.local');
  res.json({
    token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJyZWFsdXNlci0xIn0.mockSig987654321',
    user: { email, role: 'tester' },
  });
});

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

  const orderId = `ORD-${Date.now()}`;
  const order = {
    orderId,
    item,
    quantity,
    amount,
    totalPrice: amount * quantity,
    status: 'CONFIRMED',
    authReceived: Boolean(req.headers.authorization),
    correlationId,
  };
  ordersStore.set(orderId, order);
  res.status(201).json(order);
});

app.get('/api/orders/flaky', (req: Request, res: Response): void => {
  flakyCounter += 1;
  const correlationId = req.headers['x-correlation-id'] ?? null;

  if (bugMode && flakyCounter % 2 === 0) {
    res.status(503).json({ error: 'Service Temporarily Unavailable', attempt: flakyCounter, correlationId });
    return;
  }

  res.json({
    status: 'ok',
    attempt: flakyCounter,
    orders: [{ id: 1, status: 'SHIPPED' }],
    correlationId,
  });
});

app.get('/api/orders/:orderId', (req: Request, res: Response): void => {
  const raw = req.params.orderId;
  const orderId = Array.isArray(raw) ? raw[0] : raw;
  const found = ordersStore.get(orderId);
  if (!found) {
    res.status(404).json({ error: 'Order not found', orderId });
    return;
  }
  res.json({ ...found, verifiedAuth: Boolean(req.headers.authorization) });
});

app.get('/api/schema-drift', (_req: Request, res: Response) => {
  if (bugMode) {
    res.json({ id: 101, total_price: 499 });
    return;
  }
  res.json({ id: 101, totalPrice: 499, currency: 'INR' });
});

app.get('/api/slow', async (req: Request, res: Response) => {
  const requested = Number(req.query.delay ?? 3500);
  const delayMs = Number.isFinite(requested) ? Math.min(Math.max(requested, 0), 10000) : 3500;
  await new Promise((resolve) => setTimeout(resolve, delayMs));
  res.json({ status: 'ok', delayedMs: delayMs });
});

const PORT = Number(process.env.MOCK_PORT || process.env.PORT || 5001);
app.listen(PORT, () => {
  console.log(`Sample Buggy Target API running on http://localhost:${PORT} (bugMode=${bugMode})`);
});