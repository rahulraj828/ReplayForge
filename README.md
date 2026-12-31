

https://github.com/user-attachments/assets/20d96df7-6ac3-4da0-a84f-e45935e33768

# ReplayForge

**A Backend Failure Reproduction and Automated API Regression Testing Platform**

BS CSDA Thesis Project (2026-27), Indian Institute of Technology (IIT) Patna
- **Student:** Rahul Raj (`2312RES992`)
- **Supervisor:** Manish Kumar, Senior Associate at Cognizant

---

## Architecture

```text
+-----------------------+        HTTP/REST         +---------------------------+
|  React + TypeScript   | <----------------------> |  Node.js + Express + TS   |
|  Dashboard (5173)     |                          |  ReplayForge API (5000)   |
+-----------------------+                          +-------------+-------------+
                                                                 |
                         +---------------------------------------+--------------------------------------+
                         |                                       |                                      |
                         v                                       v                                      v
              +---------------------+              +---------------------------+          +-------------------------+
              |  PostgreSQL (5432)  |              |  Target / Mock API (5001) |          |  CI/CD Runner CLI       |
              |  endpoints          |              |  Toggleable bugs (500,    |          |  ci/run-regression.mjs  |
              |  captured_requests  |              |  503 flaky, slow, drift)  |          |  Exit 0 / 1 / 2         |
              |  test_scenarios     |              +---------------------------+          +-------------------------+
              |  test_runs          |
              +---------------------+
```

## Core Features

1. **Managed Endpoints (`/api/endpoints`):** Register, update, and delete REST endpoints with default headers and timeout limits.
2. **Capture & Sensitive-Data Redaction (`/api/captures/execute`):** Executes real requests (with original auth headers) and masks sensitive keys (`authorization`, `cookie`, `x-api-key`, `password`, `token`, `card_number`, etc.) as `[REDACTED]` before persisting to PostgreSQL.
3. **Deterministic Failure Replay (`/api/captures/:id/replay`):** Re-executes recorded failures against the same or overridden `targetBaseUrl` (stripping `[REDACTED]` placeholders and supporting fresh `overrideHeaders`), returning `recovered` / `regressed` status and latency delta.
4. **Configurable Assertion Engine & Scenarios (`/api/scenarios`):** Supports 7 assertion types (`status`, `status_range`, `has_field`, `field_equals`, `field_type`, `field_contains`, `max_latency_ms`) with dot-notation path lookup.
5. **Structured JSON Diff & Regression History (`/api/runs`, `/api/runs/stats`):** Tracks `added`, `removed`, and `changed` JSON fields against the previous run or source capture, alongside KPI metrics and latency charts.
6. **CI/CD Regression Gate (`ci/run-regression.mjs`):** Zero-dependency Node 22 CLI script that runs the suite, prints assertion failures and diffs, writes a JSON report, and returns standard CI exit codes.

---

## Option A: Local Setup (Local PostgreSQL)

### 1. Database
In `psql` (as `postgres`):
```sql
CREATE DATABASE replayforge_db;
\c replayforge_db
\i 'C:/Users/rahul/OneDrive/Desktop/ReplayForge/replayforge/backend/db/init.sql'
```
Configure `backend/.env`:
```env
PORT=5000
DATABASE_URL=postgresql://postgres:<YOUR_PASSWORD>@localhost:5432/replayforge_db
```

### 2. Run all 3 services (separate terminals)
```powershell
# Terminal 1 - ReplayForge API (port 5000)
cd backend; npm run dev

# Terminal 2 - Sample Buggy Target API (port 5001)
cd backend; npm run mock

# Terminal 3 - React Dashboard (port 5173)
cd frontend; npm run dev
```
Open `http://localhost:5173`.

---

## Option B: Docker Compose (Full Stack)

```powershell
docker compose up --build -d
```
- Dashboard: `http://localhost:5173`
- Backend API: `http://localhost:5000/api/health`
- Mock Target API: `http://localhost:5001/health`

> **Note:** Inside Docker networking, when the `backend` container calls `mock-target`, use `http://mock-target:5001` as the endpoint URL (or as the `targetBaseUrl` override). From your host browser, `http://localhost:5001` remains accessible for toggling Bug Mode.

---

## CI/CD CLI Runner

```powershell
node ci/run-regression.mjs --report ci-report.json
node ci/run-regression.mjs --api-url http://localhost:5000 --target-base-url http://localhost:5001
```
- Exit `0`: All scenarios passed
- Exit `1`: One or more scenarios failed or errored
- Exit `2`: ReplayForge API unreachable or returned an error

See `.github/workflows/replayforge-regression.yml` for the GitHub Actions template.

---

## API Reference

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Service & PostgreSQL health check |
| `GET/POST/PUT/DELETE` | `/api/endpoints` | Manage API endpoints |
| `POST` | `/api/captures/execute` | Execute live request, redact & store |
| `GET/DELETE` | `/api/captures` | List/filter (`failuresOnly`, `endpointId`, `method`, `limit`) & delete |
| `POST` | `/api/captures/:id/replay` | Replay captured request with comparison |
| `GET/POST/PUT/DELETE` | `/api/scenarios` | Manage test scenarios & assertions |
| `POST` | `/api/scenarios/:id/run` | Execute single scenario with JSON diff |
| `POST` | `/api/scenarios/run-all` | Execute entire regression suite |
| `GET` | `/api/runs` | Execution history (`scenarioId`, `status`, `limit`) |
| `GET` | `/api/runs/stats` | KPI totals, pass rate & recent runs |

---

## 60-Second Live Demo Script

1. Enable **Mock Bug Mode** (sidebar bottom-left).
2. Go to **Capture & Replay** and execute the default `POST /api/orders` (`amount: 2500`) request -> observe HTTP `500` and highlighted `[REDACTED]` secrets.
3. Click **Save as Scenario**, add `status == 201` and `has_field: totalPrice`.
4. Go to **Scenarios**, add `GET http://localhost:5001/api/schema-drift` (`status == 200`, `has_field: totalPrice`, `has_field: currency`), and click **Run All** -> both **FAILED**.
5. Disable **Mock Bug Mode** (simulates deploying a fix) and click **Run All** again -> both **PASSED**.
6. Click **Diff** to inspect `total_price` removed and `totalPrice` / `currency` added in **Run History & Diff**.
7. Run `node ci/run-regression.mjs --report ci-report.json` to demonstrate automated CI gating.
