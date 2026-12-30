CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS endpoints (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(120) NOT NULL,
    method VARCHAR(10) NOT NULL,
    url TEXT NOT NULL,
    default_headers JSONB DEFAULT '{}'::jsonb,
    timeout_ms INTEGER DEFAULT 5000,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS captured_requests (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    endpoint_id UUID REFERENCES endpoints(id) ON DELETE SET NULL,
    method VARCHAR(10) NOT NULL,
    url TEXT NOT NULL,
    request_headers JSONB DEFAULT '{}'::jsonb,
    request_body JSONB,
    response_status INTEGER,
    response_headers JSONB DEFAULT '{}'::jsonb,
    response_body JSONB,
    duration_ms INTEGER,
    is_failure BOOLEAN DEFAULT FALSE,
    correlation_id VARCHAR(100),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS test_scenarios (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(150) NOT NULL,
    description TEXT,
    source_capture_id UUID REFERENCES captured_requests(id) ON DELETE SET NULL,
    method VARCHAR(10) NOT NULL,
    url TEXT NOT NULL,
    request_headers JSONB DEFAULT '{}'::jsonb,
    request_body JSONB,
    assertions JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS test_runs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    scenario_id UUID REFERENCES test_scenarios(id) ON DELETE CASCADE,
    status VARCHAR(20) NOT NULL,
    actual_status INTEGER,
    actual_body JSONB,
    duration_ms INTEGER,
    assertion_results JSONB DEFAULT '[]'::jsonb,
    diff_summary JSONB,
    executed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
