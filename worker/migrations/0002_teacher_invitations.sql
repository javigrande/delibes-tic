-- Alta del profesorado mediante enlace individual de un solo uso.
-- Los profesores mantienen username pero no necesitan PIN.
CREATE TABLE IF NOT EXISTS teacher_invitations (
 token_hash TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 expires_at TEXT NOT NULL,
 used_at TEXT,
 created_by TEXT NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_teacher_invitations_user ON teacher_invitations(user_id,used_at);
