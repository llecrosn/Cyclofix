const crypto = require('crypto');
const argon2 = require('argon2');
const pool = require('../database');
const sessions = require('./session.service');

const PASSWORD_RULE = 'Le mot de passe doit contenir au moins 10 caractères, dont un chiffre.';
const PASSWORD_MAX_LENGTH = 256;
const PASSWORD_MAX_RULE = `Le mot de passe doit contenir au plus ${PASSWORD_MAX_LENGTH} caractères.`;
const EMAIL_REGEX = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
const LOGIN_MIN_RESPONSE_MS = 250;
const RESET_MIN_RESPONSE_MS = 250;
const RESET_MAX_FAILED_ATTEMPTS = 5;

const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1
};
const DUMMY_HASH = '$argon2id$v=19$m=19456,t=2,p=1$vZ/aNoQ3fJpAscMc6qu0fg$J0W93LmicYnt1A5KJKwAfyRbvHsPTfYOfzsELI9QZYs';

class ServiceError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function readObject(body) {
  return body && typeof body === 'object' && !Array.isArray(body) ? body : {};
}

function readString(value) {
  return typeof value === 'string' ? value : '';
}

function normalizeEmail(value) {
  return readString(value).trim().toLowerCase();
}

function emailIsValid(email) {
  return email.length > 0 && email.length <= 255 && EMAIL_REGEX.test(email);
}

function assertEmail(email) {
  if (!emailIsValid(email)) throw new ServiceError(400, 'Email invalide.');
}

function passwordIsValid(password) {
  return password.length >= 10 && /\d/.test(password);
}

async function hashPassword(password) {
  return argon2.hash(password, ARGON2_OPTIONS);
}

async function verifyPassword(password, storedHash) {
  if (typeof storedHash !== 'string' || !/^\$argon2id\$v=19\$m=\d+,t=\d+,p=\d+\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/.test(storedHash)) {
    return false;
  }
  return argon2.verify(storedHash, password);
}

async function waitForMinimum(startedAt, minimumMs) {
  const remaining = minimumMs - (performance.now() - startedAt);
  if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining));
}

async function inscrire(input) {
  const body = readObject(input);
  const firstName = readString(body.first_name).trim();
  const lastName = readString(body.last_name).trim();
  const email = normalizeEmail(body.email);
  const password = readString(body.password);
  const confirmation = readString(body.confirm_password);

  if (!firstName || !lastName || !email || !password || !confirmation) {
    throw new ServiceError(400, 'Tous les champs sont obligatoires.');
  }
  if (firstName.length > 100 || lastName.length > 100) {
    throw new ServiceError(400, 'Le prénom et le nom doivent contenir au plus 100 caractères.');
  }
  assertEmail(email);
  if (password !== confirmation) {
    throw new ServiceError(400, 'Les deux mots de passe ne sont pas identiques.');
  }
  if (password.length > PASSWORD_MAX_LENGTH) throw new ServiceError(400, PASSWORD_MAX_RULE);
  if (!passwordIsValid(password)) throw new ServiceError(400, PASSWORD_RULE);

  let client;
  let inTransaction = false;
  try {
    const passwordHash = await hashPassword(password);
    client = await pool.connect();
    await client.query('BEGIN');
    inTransaction = true;
    const result = await client.query(
      'INSERT INTO users (first_name, last_name, email, password_hash) VALUES ($1,$2,$3,$4) RETURNING id, first_name, last_name, email, created_at',
      [firstName, lastName, email, passwordHash]
    );
    const user = result.rows[0];
    const token = await sessions.createSession(user.id, client);
    await client.query('COMMIT');
    inTransaction = false;
    return { user, token };
  } catch (error) {
    if (inTransaction && client) await client.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') {
      console.error('Erreur PostgreSQL lors de l’inscription :', error);
      throw new ServiceError(409, 'Un compte existe déjà avec cet email.');
    }
    if (error.code === '23514') {
      console.error('Erreur PostgreSQL lors de l’inscription :', error);
      throw new ServiceError(400, error.constraint === 'users_email_format' ? 'Email invalide.' : 'Données invalides.');
    }
    throw error;
  } finally {
    if (client) client.release();
  }
}

async function connecter(input) {
  const body = readObject(input);
  const email = normalizeEmail(body.email);
  const password = readString(body.password);
  if (!email || !password) throw new ServiceError(400, 'Champs manquants.');

  const startedAt = performance.now();
  if (email.length > 255 || password.length > PASSWORD_MAX_LENGTH) {
    await waitForMinimum(startedAt, LOGIN_MIN_RESPONSE_MS);
    throw new ServiceError(401, 'Email ou mot de passe incorrect.');
  }

  const result = await pool.query(
    'SELECT id, first_name, last_name, email, password_hash, created_at FROM users WHERE email = $1',
    [email]
  );
  const user = result.rows[0];
  const valid = await verifyPassword(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !valid) {
    await waitForMinimum(startedAt, LOGIN_MIN_RESPONSE_MS);
    throw new ServiceError(401, 'Email ou mot de passe incorrect.');
  }

  const token = await sessions.createSession(user.id);
  return {
    token,
    user: {
      id: user.id,
      first_name: user.first_name,
      last_name: user.last_name,
      email: user.email,
      created_at: user.created_at
    }
  };
}

async function deconnecter(sessionId) {
  await sessions.revokeSession(sessionId);
}

async function changerMotDePasse(userId, sessionId, input) {
  const body = readObject(input);
  const currentPassword = readString(body.current_password);
  const newPassword = readString(body.new_password);
  const confirmation = readString(body.confirm_password);
  if (!currentPassword || !newPassword || !confirmation) {
    throw new ServiceError(400, 'Tous les champs sont obligatoires.');
  }
  if (newPassword !== confirmation) {
    throw new ServiceError(400, 'Les deux nouveaux mots de passe ne sont pas identiques.');
  }
  if (newPassword.length > PASSWORD_MAX_LENGTH) throw new ServiceError(400, PASSWORD_MAX_RULE);
  if (!passwordIsValid(newPassword)) throw new ServiceError(400, PASSWORD_RULE);
  if (currentPassword.length > PASSWORD_MAX_LENGTH) {
    throw new ServiceError(400, 'Mot de passe actuel incorrect.');
  }

  let client;
  let inTransaction = false;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    inTransaction = true;
    const result = await client.query('SELECT password_hash FROM users WHERE id = $1 FOR UPDATE', [userId]);
    if (!result.rowCount || !(await verifyPassword(currentPassword, result.rows[0].password_hash))) {
      await client.query('ROLLBACK');
      inTransaction = false;
      throw new ServiceError(400, 'Mot de passe actuel incorrect.');
    }
    await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [await hashPassword(newPassword), userId]);
    await client.query('DELETE FROM password_reset_codes WHERE user_id = $1', [userId]);
    await sessions.revokeOtherSessions(userId, sessionId, client);
    await client.query('COMMIT');
    inTransaction = false;
  } catch (error) {
    if (inTransaction && client) await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    if (client) client.release();
  }
}

async function demanderReinitialisation(input) {
  const body = readObject(input);
  const email = normalizeEmail(body.email);
  if (!email) throw new ServiceError(400, 'Email requis.');
  assertEmail(email);

  const startedAt = performance.now();
  const userResult = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
  if (userResult.rowCount) {
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    await pool.query(
      `INSERT INTO password_reset_codes (user_id, code, expires_at, failed_attempts)
       VALUES ($1,$2,NOW() + INTERVAL '15 minutes',0)
       ON CONFLICT (user_id) DO UPDATE SET code=$2, created_at=NOW(), expires_at=NOW() + INTERVAL '15 minutes', failed_attempts=0`,
      [userResult.rows[0].id, code]
    );
  }
  await waitForMinimum(startedAt, RESET_MIN_RESPONSE_MS);
  return { message: 'Si un compte existe avec cet email, un code a été créé. Appelez-nous au 03 84 00 00 00.' };
}

async function reinitialiserMotDePasse(input) {
  const body = readObject(input);
  const email = normalizeEmail(body.email);
  const code = readString(body.code).trim();
  const newPassword = readString(body.new_password);
  const confirmation = readString(body.confirm_password);
  if (!email || !code || !newPassword || !confirmation) {
    throw new ServiceError(400, 'Tous les champs sont obligatoires.');
  }
  if (newPassword !== confirmation) {
    throw new ServiceError(400, 'Les deux mots de passe ne sont pas identiques.');
  }
  assertEmail(email);
  if (newPassword.length > PASSWORD_MAX_LENGTH) throw new ServiceError(400, PASSWORD_MAX_RULE);
  if (!passwordIsValid(newPassword)) throw new ServiceError(400, PASSWORD_RULE);

  const startedAt = performance.now();
  const invalidCode = async () => {
    await waitForMinimum(startedAt, RESET_MIN_RESPONSE_MS);
    throw new ServiceError(400, 'Code invalide.');
  };
  let client;
  let inTransaction = false;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    inTransaction = true;
    const userResult = await client.query('SELECT id FROM users WHERE email = $1', [email]);
    if (!userResult.rowCount) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return invalidCode();
    }
    const userId = userResult.rows[0].id;
    const resetResult = await client.query(
      'SELECT code, expires_at, failed_attempts, expires_at > NOW() AS is_valid FROM password_reset_codes WHERE user_id = $1 FOR UPDATE',
      [userId]
    );
    const record = resetResult.rows[0];
    if (!record || !record.is_valid || record.failed_attempts >= RESET_MAX_FAILED_ATTEMPTS) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return invalidCode();
    }
    const wellFormed = /^[0-9]{6}$/.test(code);
    const matches = wellFormed && crypto.timingSafeEqual(Buffer.from(record.code, 'ascii'), Buffer.from(code, 'ascii'));
    if (!matches) {
      const attemptResult = await client.query(
        'UPDATE password_reset_codes SET failed_attempts = failed_attempts + 1 WHERE user_id = $1 RETURNING failed_attempts',
        [userId]
      );
      if (attemptResult.rows[0].failed_attempts >= RESET_MAX_FAILED_ATTEMPTS) {
        await client.query('DELETE FROM password_reset_codes WHERE user_id = $1', [userId]);
      }
      await client.query('COMMIT');
      inTransaction = false;
      return invalidCode();
    }
    await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [await hashPassword(newPassword), userId]);
    await client.query('DELETE FROM password_reset_codes WHERE user_id = $1', [userId]);
    await sessions.revokeAllSessions(userId, client);
    await client.query('COMMIT');
    inTransaction = false;
  } catch (error) {
    if (inTransaction && client) await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    if (client) client.release();
  }
  return { message: 'Mot de passe changé, connectez-vous.' };
}

async function lireCodeKarim(key, inputEmail) {
  const expectedKey = process.env.API_KEY;
  const providedBytes = typeof key === 'string' ? Buffer.from(key, 'utf8') : Buffer.alloc(0);
  const expectedBytes = typeof expectedKey === 'string' ? Buffer.from(expectedKey, 'utf8') : Buffer.alloc(0);
  if (expectedBytes.length < 32 || providedBytes.length !== expectedBytes.length || !crypto.timingSafeEqual(providedBytes, expectedBytes)) {
    throw new ServiceError(403, 'Clé incorrecte.');
  }
  const email = normalizeEmail(inputEmail);
  assertEmail(email);
  const result = await pool.query(
    'SELECT prc.code, prc.expires_at FROM password_reset_codes prc JOIN users u ON u.id = prc.user_id WHERE u.email = $1 AND prc.expires_at > NOW() AND prc.failed_attempts < $2',
    [email, RESET_MAX_FAILED_ATTEMPTS]
  );
  if (!result.rowCount) throw new ServiceError(404, 'Aucun code pour cet email.');
  return result.rows[0];
}

module.exports = {
  inscrire,
  connecter,
  deconnecter,
  changerMotDePasse,
  demanderReinitialisation,
  reinitialiserMotDePasse,
  lireCodeKarim
};
