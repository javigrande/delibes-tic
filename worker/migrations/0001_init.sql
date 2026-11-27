CREATE TABLE IF NOT EXISTS users (
 id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('admin','teacher')),
 pin_hash TEXT NOT NULL, salt TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
 failed_attempts INTEGER NOT NULL DEFAULT 0, locked_until TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sessions (
 token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 expires_at TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS locations (
 id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1
);
INSERT OR IGNORE INTO locations(id,name) VALUES
 ('L-6A','Aula de 6.º A'),('L-6B','Aula de 6.º B'),('L-5A','Aula de 5.º A'),
 ('L-5B','Aula de 5.º B'),('L-PROF','Sala de profesores'),('L-BIB','Biblioteca'),
 ('L-INF','Aula de informática'),('L-OTRA','Otra ubicación');
CREATE TABLE IF NOT EXISTS assets (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL,
 location_id TEXT REFERENCES locations(id), tag TEXT UNIQUE, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS incidents (
 id TEXT PRIMARY KEY, reporter_id TEXT NOT NULL REFERENCES users(id),
 location_id TEXT NOT NULL REFERENCES locations(id), asset_id TEXT REFERENCES assets(id),
 device_type TEXT NOT NULL, problem TEXT NOT NULL, impact TEXT NOT NULL,
 details TEXT NOT NULL DEFAULT '', diagnostics TEXT NOT NULL DEFAULT '{}',
 priority TEXT NOT NULL DEFAULT 'media' CHECK(priority IN ('baja','media','alta')),
 status TEXT NOT NULL DEFAULT 'pendiente' CHECK(status IN ('pendiente','en_proceso','pendiente_material','derivada','resuelta','reabierta')),
 resolution TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_incidents_status ON incidents(status,created_at);
CREATE INDEX IF NOT EXISTS idx_incidents_reporter ON incidents(reporter_id,created_at);
CREATE TABLE IF NOT EXISTS incident_events (
 id TEXT PRIMARY KEY, incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
 actor_id TEXT NOT NULL REFERENCES users(id), type TEXT NOT NULL,
 note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS photos (
 id TEXT PRIMARY KEY, incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
 object_key TEXT NOT NULL, mime TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS push_subscriptions (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 endpoint TEXT NOT NULL UNIQUE, subscription_json TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
