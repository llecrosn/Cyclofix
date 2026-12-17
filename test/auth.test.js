const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const argon2 = require('argon2');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

process.env.API_KEY = 'ab'.repeat(32);
const pool = require('../database');

const {
  inscrire,
  connecter,
  deconnecter,
  changerMotDePasse,
  demanderReinitialisation,
  reinitialiserMotDePasse,
  lireCodeKarim
} = require('../controllers/auth.controller');
const auth = require('../middlewares/auth');
const verifierAccesPage = require('../middlewares/pageAuth');

function failNext(err) {
  throw err;
}

function mockDatabase(t) {
  const handlers = {
    query: async () => { throw new Error('Unexpected database query'); },
    connect: async () => { throw new Error('Unexpected database connection'); }
  };
  t.mock.method(pool, 'query', (...args) => handlers.query(...args));
  t.mock.method(pool, 'connect', (...args) => handlers.connect(...args));
  return handlers;
}

function response() {
  return {
    statusCode: 200,
    body: undefined,
    cookieValues: {},
    clearedCookies: [],
    headers: {},
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    cookie(name, value, options) { this.cookieValues[name] = { value, options }; return this; },
    clearCookie(name, options) { this.clearedCookies.push({ name, options }); return this; },
    set(name, value) { this.headers[name.toLowerCase()] = value; return this; },
    redirect(status, location) { this.statusCode = status; this.location = location; return this; }
  };
}

const demoHash = '$argon2id$v=19$m=19456,t=2,p=1$/NAxHhP87pwzq83t25gsgA$UzT531ECpIcCFFa59PfLViOa+m53kybAdxlCoHBlmEY';

test('inscription confirme le mot de passe et écrit compte + session dans une transaction', async (t) => {
  const database = mockDatabase(t);
  const statements = [];
  database.connect = async () => ({
    async query(sql, values = []) {
      statements.push(sql.trim().split(/\s+/).slice(0, 3).join(' '));
      if (sql.includes('INSERT INTO users')) {
        assert.match(values[3], /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/);
        assert.equal(await argon2.verify(values[3], 'CycloFix2026!'), true);
        return { rows: [{ id: 8, first_name: 'Alice', last_name: 'Martin', email: 'alice@example.com', created_at: new Date() }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {}
  });
  const req = { body: {
      first_name: 'Alice', last_name: 'Martin', email: 'Alice@Example.com',
      password: 'CycloFix2026!', confirm_password: 'CycloFix2026!'
    } };
  const res = response();
  await inscrire(req, res, failNext);
  assert.equal(res.statusCode, 201);
  assert.equal('token' in res.body, false);
  assert.match(res.cookieValues.cyclo_fix_session.value, /^[a-f0-9]{64}$/);
  assert.equal(res.cookieValues.cyclo_fix_session.options.httpOnly, true);
  assert.equal(res.cookieValues.cyclo_fix_session.options.sameSite, 'lax');
  assert.equal(res.cookieValues.cyclo_fix_session.options.maxAge, 2 * 60 * 60 * 1000);
  assert.deepEqual(statements.slice(0, 2), ['BEGIN', 'INSERT INTO users']);
  assert.ok(statements.includes('COMMIT'));
  assert.equal(statements.at(-1), 'COMMIT');
});

test('inscription refuse des mots de passe différents sans ouvrir une transaction', async (t) => {
  const database = mockDatabase(t);
  let connected = false;
  database.connect = async () => { connected = true; throw new Error('Should not connect'); };
  const res = response();
  await inscrire({ body: {
      first_name: 'Alice', last_name: 'Martin', email: 'alice@example.com',
      password: 'CycloFix2026!', confirm_password: 'OtherPass2026!'
    } }, res, failNext);
  assert.equal(res.statusCode, 400);
  assert.equal(connected, false);
});

test('inscription refuse les emails mal formés, les champs non-chaînes et les mots de passe trop longs', async (t) => {
  const database = mockDatabase(t);
  let connected = false;
  database.connect = async () => { connected = true; throw new Error('Should not connect'); };

  for (const badEmail of ['alice@test..com', 'alice@.test.com', 'alice@test.com.']) {
    const res = response();
    await inscrire({ body: {
        first_name: 'Alice', last_name: 'Martin', email: badEmail,
        password: 'CycloFix2026!', confirm_password: 'CycloFix2026!'
      } }, res, failNext);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, 'Email invalide.');

    const forgotRes = response();
    await demanderReinitialisation({ body: { email: badEmail } }, forgotRes, failNext);
    assert.equal(forgotRes.statusCode, 400);
    assert.equal(forgotRes.body.message, 'Email invalide.');
  }

  const nonStringRes = response();
  await inscrire({ body: {
      first_name: {}, last_name: 'Martin', email: 'alice@example.com',
      password: 'CycloFix2026!', confirm_password: 'CycloFix2026!'
    } }, nonStringRes, failNext);
  assert.equal(nonStringRes.statusCode, 400);

  const arrayBodyRes = response();
  await inscrire({ body: ['not', 'an', 'object'] }, arrayBodyRes, failNext);
  assert.equal(arrayBodyRes.statusCode, 400);

  const tooLongPass = 'A'.repeat(256) + '1';
  const longPassRes = response();
  await inscrire({ body: {
      first_name: 'Alice', last_name: 'Martin', email: 'alice@example.com',
      password: tooLongPass, confirm_password: tooLongPass
    } }, longPassRes, failNext);
  assert.equal(longPassRes.statusCode, 400);
  assert.equal(connected, false);
});

test('inscription convertit les erreurs PostgreSQL 23505 et 23514 en réponses métier', async (t) => {
  const database = mockDatabase(t);
  const logError = t.mock.method(console, 'error', () => {});
  database.connect = async () => ({
    async query(sql) {
      if (sql.includes('INSERT INTO users')) {
        const err = new Error('unique violation');
        err.code = '23505';
        throw err;
      }
      return { rows: [], rowCount: 0 };
    },
    release() {}
  });
  const duplicateRes = response();
  await inscrire({ body: {
      first_name: 'Alice', last_name: 'Martin', email: 'alice@example.com',
      password: 'CycloFix2026!', confirm_password: 'CycloFix2026!'
    } }, duplicateRes, failNext);
  assert.equal(duplicateRes.statusCode, 409);
  assert.equal(duplicateRes.body.message, 'Un compte existe déjà avec cet email.');

  database.connect = async () => ({
    async query(sql) {
      if (sql.includes('INSERT INTO users')) {
        const err = new Error('check violation');
        err.code = '23514';
        err.constraint = 'users_email_format';
        throw err;
      }
      return { rows: [], rowCount: 0 };
    },
    release() {}
  });
  const checkRes = response();
  await inscrire({ body: {
      first_name: 'Alice', last_name: 'Martin', email: 'alice@example.com',
      password: 'CycloFix2026!', confirm_password: 'CycloFix2026!'
    } }, checkRes, failNext);
  assert.equal(checkRes.statusCode, 400);
  assert.equal(checkRes.body.message, 'Email invalide.');
  assert.deepEqual(logError.mock.calls.map(call => call.arguments[1].code), ['23505', '23514']);
});

test('inscription accepte les mots de passe conformes de plus de 72 octets', async (t) => {
  const database = mockDatabase(t);
  const password = 'é'.repeat(40) + '1';
  database.connect = async () => ({
    async query(sql, values = []) {
      if (sql.includes('INSERT INTO users')) {
        assert.ok(Buffer.byteLength(password, 'utf8') > 72);
        assert.equal(await argon2.verify(values[3], password), true);
        return { rows: [{ id: 9, first_name: 'Alice', last_name: 'Martin', email: 'alice@example.com', created_at: new Date() }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {}
  });
  const res = response();
  await inscrire({ body: {
      first_name: 'Alice', last_name: 'Martin', email: 'alice@example.com',
      password, confirm_password: password
    } }, res, failNext);
  assert.equal(res.statusCode, 201);
});

test('les comptes du seed utilisent Argon2id pour le mot de passe de démonstration', async (t) => {
  const database = mockDatabase(t);
  const seed = fs.readFileSync(path.join(__dirname, '../database/seed.sql'), 'utf8');
  const hashes = [...seed.matchAll(/'(\$argon2id\$[^']+)'/g)].map(match => match[1]);
  assert.equal(hashes.length, 2);
  assert.notEqual(hashes[0], hashes[1]);
  assert.ok(await Promise.all(hashes.map(hash => argon2.verify(hash, 'CycloFix2026!'))).then(results => results.every(Boolean)));
});

test('email absent, mauvais mot de passe et mot de passe trop long ont le même message et un délai plancher', async (t) => {
  const database = mockDatabase(t);
  database.query = async (_sql, [email]) => email === 'alice@test.com'
      ? { rows: [{ id: 1, email, password_hash: demoHash }], rowCount: 1 }
      : { rows: [], rowCount: 0 };
  const results = [];
  for (const [email, password] of [
    ['absent@test.com', 'WrongPass2026!'],
    ['alice@test.com', 'WrongPass2026!'],
    ['alice@test.com', 'A'.repeat(257)]
  ]) {
    const res = response();
    const started = performance.now();
    await connecter({ body: { email, password } }, res, failNext);
    results.push({ res, duration: performance.now() - started });
  }
  assert.ok(results.every(result => result.res.statusCode === 401));
  assert.ok(results.every(result => result.res.body.message === 'Email ou mot de passe incorrect.'));
  assert.ok(results.every(result => result.duration >= 245));
});

test('demande de code renvoie le même message neutre pour un email inconnu', async (t) => {
  const database = mockDatabase(t);
  database.query = async () => ({ rows: [], rowCount: 0 });
  const res = response();
  const started = performance.now();
  await demanderReinitialisation({ body: { email: 'absent@test.com' } }, res, failNext);
  const duration = performance.now() - started;
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.message, 'Si un compte existe avec cet email, un code a été créé. Appelez-nous au 03 84 00 00 00.');
  assert.ok(duration >= 245);
});

test('un code de récupération incorrect est compté sous verrou et reçoit le même refus', async (t) => {
  const database = mockDatabase(t);
  const statements = [];
  let failedAttempts = 0;
  database.connect = async () => ({
    async query(sql) {
      statements.push(sql.trim());
      if (sql.includes('SELECT id FROM users')) return { rows: [{ id: 5 }], rowCount: 1 };
      if (sql.includes('SELECT code, expires_at')) {
        return { rows: [{ code: '123456', expires_at: new Date(Date.now() + 60_000), failed_attempts: 0, is_valid: true }], rowCount: 1 };
      }
      if (sql.includes('UPDATE password_reset_codes SET failed_attempts')) {
        failedAttempts += 1;
        return { rows: [{ failed_attempts: failedAttempts }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {}
  });
  const res = response();
  await reinitialiserMotDePasse({ body: {
      email: 'alice@test.com', code: '000000', new_password: 'CycloFix2026!', confirm_password: 'CycloFix2026!'
    } }, res, failNext);
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.message, 'Code invalide.');
  assert.ok(statements.some(sql => sql.includes('FOR UPDATE')));
  assert.ok(statements.includes('COMMIT'));
  assert.equal(failedAttempts, 1);
});

test('le cinquième code incorrect invalide le code de récupération', async (t) => {
  const database = mockDatabase(t);
  const statements = [];
  database.connect = async () => ({
    async query(sql) {
      statements.push(sql.trim());
      if (sql.includes('SELECT id FROM users')) return { rows: [{ id: 5 }], rowCount: 1 };
      if (sql.includes('SELECT code, expires_at')) {
        return { rows: [{ code: '123456', expires_at: new Date(Date.now() + 60_000), failed_attempts: 4, is_valid: true }], rowCount: 1 };
      }
      if (sql.includes('UPDATE password_reset_codes SET failed_attempts')) return { rows: [{ failed_attempts: 5 }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
    release() {}
  });
  const res = response();
  await reinitialiserMotDePasse({ body: {
      email: 'alice@test.com', code: '000000', new_password: 'CycloFix2026!', confirm_password: 'CycloFix2026!'
    } }, res, failNext);
  assert.equal(res.statusCode, 400);
  assert.ok(statements.some(sql => sql.startsWith('DELETE FROM password_reset_codes')));
  assert.ok(statements.includes('COMMIT'));
});

test('réinitialiser le mot de passe consomme le code et ferme toutes les sessions', async (t) => {
  const database = mockDatabase(t);
  let codeExists = true;
  const statements = [];
  database.connect = async () => ({
    async query(sql) {
      statements.push(sql.trim());
      if (sql.includes('SELECT id FROM users')) return { rows: [{ id: 5 }], rowCount: 1 };
      if (sql.includes('SELECT code, expires_at')) {
        return codeExists
            ? { rows: [{ code: '123456', expires_at: new Date(Date.now() + 60_000), failed_attempts: 0, is_valid: true }], rowCount: 1 }
            : { rows: [], rowCount: 0 };
      }
      if (sql.startsWith('DELETE FROM password_reset_codes')) codeExists = false;
      return { rows: [], rowCount: 1 };
    },
    release() {}
  });
  const req = { body: {
      email: 'alice@test.com', code: '123456', new_password: 'CycloFix2026!', confirm_password: 'CycloFix2026!'
    } };
  const first = response();
  await reinitialiserMotDePasse(req, first, failNext);
  assert.equal(first.statusCode, 200);
  assert.equal(first.body.message, 'Mot de passe changé, connectez-vous.');
  assert.equal(first.clearedCookies[0].name, 'cyclo_fix_session');
  assert.ok(statements.some(sql => sql.startsWith('DELETE FROM sessions')));
  assert.ok(statements.includes('COMMIT'));

  const second = response();
  await reinitialiserMotDePasse(req, second, failNext);
  assert.equal(second.statusCode, 400);
  assert.equal(second.body.message, 'Code invalide.');
});

test('déconnexion supprime l’empreinte persistée du jeton', async (t) => {
  const database = mockDatabase(t);
  const rawToken = 'fe'.repeat(32);
  const expectedDigest = crypto.createHash('sha256').update(rawToken).digest('hex');
  let deleted;
  database.query = async (sql, values) => {
    assert.match(sql, /DELETE FROM sessions/);
    deleted = values[0];
    return { rows: [], rowCount: 1 };
  };
  const res = response();
  await deconnecter({
    headers: { cookie: `cyclo_fix_session=${rawToken}` },
    sessionId: expectedDigest
  }, res, failNext);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.message, 'Vous êtes déconnecté');
  assert.equal(deleted, expectedDigest);
  assert.equal(res.clearedCookies[0].name, 'cyclo_fix_session');
});

test('une erreur SQL inattendue est transmise à next(err)', async (t) => {
  const database = mockDatabase(t);
  const dbError = new Error('connection lost');
  database.query = async () => { throw dbError; };
  let forwarded;
  const res = response();

  await deconnecter({ sessionId: 'aa'.repeat(32) }, res, err => {
    forwarded = err;
  });

  assert.equal(forwarded, dbError);
});

test('changer le mot de passe invalide les codes actifs, conserve la session courante et ferme les autres', async (t) => {
  const database = mockDatabase(t);
  const statements = [];
  let resetCodeDeletion;
  let sessionDeletion;
  const rawToken = 'ef'.repeat(32);
  const digest = crypto.createHash('sha256').update(rawToken).digest('hex');

  database.connect = async () => ({
    async query(sql, values = []) {
      statements.push(sql.trim());
      if (sql.includes('SELECT password_hash')) {
        return { rows: [{ password_hash: demoHash }], rowCount: 1 };
      }
      if (sql.includes('DELETE FROM password_reset_codes')) resetCodeDeletion = values;
      if (sql.includes('DELETE FROM sessions')) sessionDeletion = values;
      return { rows: [], rowCount: 1 };
    },
    release() {}
  });

  const res = response();
  await changerMotDePasse({
    headers: { cookie: `cyclo_fix_session=${rawToken}` },
    sessionId: digest,
    body: {
      current_password: 'CycloFix2026!',
      new_password: 'NewCyclo2027!',
      confirm_password: 'NewCyclo2027!'
    },
    user: { id: 7 }
  }, res, failNext);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(resetCodeDeletion, [7]);
  assert.deepEqual(sessionDeletion, [7, digest]);
  assert.equal(statements[0], 'BEGIN');
  assert.equal(statements.at(-1), 'COMMIT');
});

test('clé Karim documentée correspond à API_KEY, valide l’email et n’effectue la lecture qu’avec la bonne clé', async (t) => {
  const database = mockDatabase(t);
  let called = false;
  database.query = async () => { called = true; return { rows: [{ code: '001234', expires_at: new Date() }], rowCount: 1 }; };

  const denied = response();
  await lireCodeKarim({ headers: { 'x-api-key': 'wrong' }, query: { email: 'alice@test.com' } }, denied, failNext);
  assert.equal(denied.statusCode, 403);
  assert.equal(called, false);

  const missingEmail = response();
  await lireCodeKarim({ headers: { 'x-api-key': process.env.API_KEY }, query: {} }, missingEmail, failNext);
  assert.equal(missingEmail.statusCode, 400);
  assert.equal(called, false);

  const invalidEmail = response();
  await lireCodeKarim({ headers: { 'x-api-key': process.env.API_KEY }, query: { email: 'alice@test..com' } }, invalidEmail, failNext);
  assert.equal(invalidEmail.statusCode, 400);
  assert.equal(called, false);

  const accepted = response();
  await lireCodeKarim({ headers: { 'x-api-key': process.env.API_KEY }, query: { email: 'alice@test.com' } }, accepted, failNext);
  assert.equal(accepted.statusCode, 200);
  assert.equal(called, true);
});

test('authentification vérifie uniquement l’empreinte du jeton et expose req.sessionId', async (t) => {
  const database = mockDatabase(t);
  const rawToken = 'cd'.repeat(32);
  const digest = crypto.createHash('sha256').update(rawToken).digest('hex');
  database.query = async (sql, values) => {
    assert.match(sql, /WHERE s\.id = \$1 AND s\.expires_at > NOW\(\)/);
    assert.deepEqual(values, [digest]);
    return { rows: [{ id: 3, first_name: 'Alice', last_name: 'Martin', email: 'alice@test.com', created_at: new Date() }], rowCount: 1 };
  };
  let nextCalled = false;
  const req = { headers: { cookie: `cyclo_fix_session=${rawToken}` } };
  const res = response();
  await auth(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
  assert.equal(req.user.id, 3);
  assert.equal(req.user.first_name, 'Alice');
  assert.equal(req.sessionId, digest);
  assert.equal('session_id' in req.user, false);
});

test('le middleware refuse un jeton Bearer sans cookie de session', async (t) => {
  const database = mockDatabase(t);
  let queried = false;
  database.query = async () => { queried = true; return { rows: [], rowCount: 0 }; };
  const res = response();

  await auth({ headers: { authorization: `Bearer ${'cd'.repeat(32)}` } }, res, () => {
    assert.fail('Le middleware ne doit accepter que le cookie de session.');
  });

  assert.equal(res.statusCode, 401);
  assert.equal(queried, false);
});

test('la page de compte redirige côté serveur si aucun cookie de session n’est présent', async (t) => {
  const database = mockDatabase(t);
  let queried = false;
  database.query = async () => { queried = true; return { rows: [], rowCount: 0 }; };
  const res = response();
  await verifierAccesPage({ headers: {}, originalUrl: '/account?msg=changed' }, res, () => {
    assert.fail('La page ne doit pas être rendue sans session.');
  });
  assert.equal(res.statusCode, 302);
  assert.equal(res.location, '/login?next=%2Faccount%3Fmsg%3Dchanged');
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.equal(queried, false);
});

test('le cookie donne accès à la page seulement si sa session existe en base', async (t) => {
  const database = mockDatabase(t);
  const rawToken = 'de'.repeat(32);
  const digest = crypto.createHash('sha256').update(rawToken).digest('hex');
  database.query = async (_sql, values) => {
    assert.deepEqual(values, [digest]);
    return { rows: [{ '?column?': 1 }], rowCount: 1 };
  };
  let nextCalled = false;
  const res = response();
  await verifierAccesPage({
    headers: { cookie: `cyclo_fix_session=${rawToken}` },
    originalUrl: '/change-password'
  }, res, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['cache-control'], 'no-store');
});

test('le middleware API accepte le cookie et rejette une session expirée en le supprimant', async (t) => {
  const database = mockDatabase(t);
  const rawToken = 'df'.repeat(32);
  const digest = crypto.createHash('sha256').update(rawToken).digest('hex');
  database.query = async (_sql, values) => {
    assert.deepEqual(values, [digest]);
    return { rows: [], rowCount: 0 };
  };
  const res = response();

  await auth({ headers: { cookie: `cyclo_fix_session=${rawToken}` } }, res, () => {
    assert.fail('Une session expirée ne doit pas être acceptée.');
  });
  assert.equal(res.statusCode, 401);
  assert.equal(res.clearedCookies[0].name, 'cyclo_fix_session');
});

test('Swagger décrit l’API de Karim avec le schéma API key et compile toutes les vues EJS', () => {
  const spec = require('../docs/swagger');
  assert.deepEqual(spec.paths['/auth/karim/code'].get.security, [{ apiKeyAuth: [] }]);
  assert.ok(spec.paths['/auth/karim/code'].get.responses['400']);
  assert.equal('bearerAuth' in spec.components.securitySchemes, false);
  assert.deepEqual(spec.components.schemas.AuthResponse.required, ['user']);
  assert.equal('token' in spec.components.schemas.AuthResponse.properties, false);
  assert.deepEqual(spec.components.securitySchemes.apiKeyAuth, { type: 'apiKey', in: 'header', name: 'x-api-key' });
  const cookieScheme = spec.components.securitySchemes.sessionCookie;
  assert.equal(cookieScheme.type, 'apiKey');
  assert.equal(cookieScheme.in, 'cookie');
  assert.equal(cookieScheme.name, 'cyclo_fix_session');
  assert.ok(spec.paths['/auth/me'].get.security.some(scheme => scheme.sessionCookie));
  for (const template of fs.readdirSync(path.join(__dirname, '../views')).filter(file => file.endsWith('.ejs'))) {
    const ejs = require('ejs');
    ejs.compile(fs.readFileSync(path.join(__dirname, '../views', template), 'utf8'), { filename: template });
  }
});
