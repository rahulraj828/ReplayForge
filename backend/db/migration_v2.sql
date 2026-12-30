ALTER TABLE test_scenarios
  ADD COLUMN IF NOT EXISTS baseline_run_id UUID REFERENCES test_runs(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS baseline_status INTEGER,
  ADD COLUMN IF NOT EXISTS baseline_body JSONB,
  ADD COLUMN IF NOT EXISTS ignored_paths JSONB DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS environments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name VARCHAR(100) UNIQUE NOT NULL,
  base_url TEXT NOT NULL,
  encrypted_headers TEXT,
  header_keys JSONB DEFAULT '[]'::jsonb,
  is_default BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS workflows (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name VARCHAR(150) NOT NULL,
  description TEXT,
  steps JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS workflow_runs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  workflow_id UUID REFERENCES workflows(id) ON DELETE CASCADE,
  status VARCHAR(20) NOT NULL,
  duration_ms INTEGER,
  step_results JSONB DEFAULT '[]'::jsonb,
  extracted_keys JSONB DEFAULT '[]'::jsonb,
  executed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS alert_webhooks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name VARCHAR(100) NOT NULL,
  url TEXT NOT NULL,
  channel_type VARCHAR(20) DEFAULT 'generic',
  enabled BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS schedules (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name VARCHAR(120) NOT NULL,
  interval_minutes INTEGER NOT NULL DEFAULT 60,
  environment_id UUID REFERENCES environments(id) ON DELETE SET NULL,
  scenario_ids JSONB DEFAULT '[]'::jsonb,
  enabled BOOLEAN DEFAULT TRUE,
  last_run_at TIMESTAMP WITH TIME ZONE,
  last_status VARCHAR(20),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);