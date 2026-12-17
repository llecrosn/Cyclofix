const crypto = require('crypto');
const pool = require('../database');

function digestSessionToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

async function createSession(userId, executor = pool) {
  const token = crypto.randomBytes(32).toString('hex');
  await executor.query('DELETE FROM sessions WHERE expires_at <= NOW()');
  await executor.query(
    "INSERT INTO sessions (id, user_id, expires_at) VALUES ($1,$2,NOW() + INTERVAL '2 hours')",
    [digestSessionToken(token), userId]
  );
  return token;
}

async function authenticateSession(token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/i.test(token)) return null;
  const sessionId = digestSessionToken(token);
  const result = await pool.query(
    `SELECT u.id, u.first_name, u.last_name, u.email, u.created_at
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id = $1 AND s.expires_at > NOW()`,
    [sessionId]
  );
  return result.rowCount ? { user: result.rows[0], sessionId } : null;
}

async function sessionExists(token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/i.test(token)) return false;
  const result = await pool.query(
    'SELECT 1 FROM sessions WHERE id = $1 AND expires_at > NOW()',
    [digestSessionToken(token)]
  );
  return result.rowCount > 0;
}

async function revokeSession(sessionId, executor = pool) {
  await executor.query('DELETE FROM sessions WHERE id = $1', [sessionId]);
}

async function revokeOtherSessions(userId, sessionId, executor) {
  await executor.query('DELETE FROM sessions WHERE user_id = $1 AND id <> $2', [userId, sessionId]);
}

async function revokeAllSessions(userId, executor) {
  await executor.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
}

module.exports = {
  digestSessionToken,
  createSession,
  authenticateSession,
  sessionExists,
  revokeSession,
  revokeOtherSessions,
  revokeAllSessions
};
