CREATE TABLE IF NOT EXISTS chunks (
    tenant text NOT NULL,
    chunk_id text NOT NULL,
    doc text NOT NULL,
    section text NOT NULL,
    content text NOT NULL,
    active boolean NOT NULL,
    effective_date date NOT NULL,
    expires_at date,
    revision integer NOT NULL DEFAULT 1,
    PRIMARY KEY (tenant, chunk_id),
    CHECK (expires_at IS NULL OR expires_at > effective_date)
);

CREATE TABLE IF NOT EXISTS embeddings (
    tenant text NOT NULL,
    chunk_id text NOT NULL,
    revision integer NOT NULL,
    model text NOT NULL,
    embedding vector(1536) NOT NULL,
    PRIMARY KEY (tenant, chunk_id, model),
    FOREIGN KEY (tenant, chunk_id) REFERENCES chunks (tenant, chunk_id)
);

CREATE OR REPLACE VIEW eligible AS
SELECT * FROM chunks WHERE active AND effective_date <= CURRENT_DATE
  AND (expires_at IS NULL OR expires_at > CURRENT_DATE);

CREATE TABLE IF NOT EXISTS events (
    tenant text NOT NULL,
    event_id text NOT NULL,
    state text NOT NULL CHECK (state IN ('missing','delivered','timeout')),
    dedup boolean NOT NULL,
    version integer NOT NULL DEFAULT 1,
    receipt text,
    PRIMARY KEY (tenant, event_id),
    CHECK ((state = 'delivered') = (receipt IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS tickets (
    tenant text NOT NULL,
    ticket_id text NOT NULL,
    message text NOT NULL,
    event_id text,
    intent text NOT NULL,
    engine text NOT NULL,
    draft_response text NOT NULL,
    citations jsonb NOT NULL,
    status text NOT NULL CHECK (status IN ('checking','awaiting_approval','approved',
        'rejected','blocked','invalidated','answered','abstained')),
    diagnosis text NOT NULL DEFAULT '',
    event_version integer,
    receipt text,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant,ticket_id),
    FOREIGN KEY (tenant,event_id) REFERENCES events (tenant,event_id)
);

CREATE TABLE IF NOT EXISTS executions (
    tenant text NOT NULL,
    command_key text NOT NULL,
    event_id text NOT NULL,
    ticket_id text NOT NULL,
    receipt text NOT NULL,
    executed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant,command_key),
    UNIQUE (tenant,event_id),
    FOREIGN KEY (tenant,ticket_id) REFERENCES tickets (tenant,ticket_id),
    FOREIGN KEY (tenant,event_id) REFERENCES events (tenant,event_id)
);

CREATE TABLE IF NOT EXISTS audit (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant text NOT NULL,
    ticket_id text NOT NULL,
    kind text NOT NULL,
    actor text NOT NULL,
    details jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (tenant,ticket_id) REFERENCES tickets (tenant,ticket_id)
);
CREATE INDEX IF NOT EXISTS audit_ticket ON audit (tenant,ticket_id,id);
CREATE INDEX IF NOT EXISTS recent_tickets ON tickets (tenant,created_at DESC);

-- Migração aditiva. Os atendimentos anteriores continuam acessíveis pelo histórico.
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS customer_name text NOT NULL DEFAULT '';
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS company text NOT NULL DEFAULT '';
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS portrait smallint;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS resolved boolean NOT NULL DEFAULT false;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS last_read timestamptz;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS suggestion_version bigint NOT NULL DEFAULT 0;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS suggestion_state text NOT NULL DEFAULT 'ready'
    CHECK(suggestion_state IN ('ready','pending','error'));
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS context_size integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS messages (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant text NOT NULL,
    ticket_id text NOT NULL,
    message_id text NOT NULL,
    kind text NOT NULL CHECK(kind IN ('customer','reply','note')),
    body text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE(tenant,ticket_id,message_id),
    FOREIGN KEY (tenant,ticket_id) REFERENCES tickets(tenant,ticket_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS message_history ON messages (tenant,ticket_id,id DESC);
