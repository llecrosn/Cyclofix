#!/usr/bin/env node

require('dotenv').config();

const crypto = require('crypto');
const argon2 = require('argon2');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const pool = require('../database');
const swagger = require('../docs/swagger');

const ORIGIN = (process.env.BASE_URL || `http://127.0.0.1:${process.env.PORT || 3000}`).replace(/\/$/, '');
const API = `${ORIGIN}/api`;
const PREFIX = `cyclofix-verifier-${crypto.randomUUID()}`;
const EMAIL = `${PREFIX}@example.com`;
const BAD_DOUBLE_DOT_EMAIL = `${PREFIX}@test..com`;
const UNKNOWN_EMAIL = `${PREFIX}-absent@example.com`;
const PASSWORD = 'CycloFix2026!';
const CHANGED_PASSWORD = 'NewCyclo2027!';
const RECOVERED_PASSWORD = 'Recovered2028!';
const testEmails = [EMAIL, BAD_DOUBLE_DOT_EMAIL];

let passed = 0;
let failed = 0;
let networkAvailable = false;

function section(title) {
  console.log(`\n--- ${title}`);
}

function check(name, condition, detail = '') {
  if (condition) passed += 1;
  else failed += 1;
  console.log(`${condition ? 'OK  ' : 'NON '} ${name}${condition || !detail ? '' : ` -> ${detail}`}`);
}

function info(result) {
  const message = result?.json?.message;
  return `${result?.status ?? 'sans réponse'}${message ? ` · ${message}` : ''}`;
}

function cookieFromResponse(result) {
  return result?.headers.get('set-cookie')?.split(';', 1)[0] || '';
}

function tokenFromCookie(cookie) {
  const prefix = 'cyclo_fix_session=';
  return cookie.startsWith(prefix) ? cookie.slice(prefix.length) : '';
}

async function request(pathname, { method = 'GET', body, cookie, headers = {} } = {}) {
  const requestHeaders = { ...headers };
  if (body !== undefined) requestHeaders['Content-Type'] = 'application/json';
  if (cookie) requestHeaders.Cookie = cookie;
  const response = await fetch(`${API}${pathname}`, {
    method,
    headers: requestHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual'
  });
  const text = await response.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* réponse HTML ou vide */ }
  return { status: response.status, json, headers: response.headers, text };
}

function registration(email, extra = {}) {
  return {
    first_name: 'Test',
    last_name: 'CycloFix',
    email,
    password: PASSWORD,
    confirm_password: PASSWORD,
    ...extra
  };
}

function resetBody(email, code, password = RECOVERED_PASSWORD, confirm = password) {
  return { email, code, new_password: password, confirm_password: confirm };
}

async function main() {
  section('Schéma PostgreSQL');
  try {
    execSync('npm run initDB', {
      cwd: path.join(__dirname, '..'),
      env: process.env,
      encoding: 'utf8',
      stdio: 'pipe'
    });
    check('npm run initDB applique le schéma sans supprimer les données', true);
  } catch (error) {
    const output = `${error.stderr || ''}${error.stdout || ''}`.trim();
    const detail = output.split('\n').slice(-3).join(' · ') || error.message;
    check('npm run initDB applique le schéma sans supprimer les données', false, detail);
    console.log('Vérifiez que PostgreSQL tourne, que la base cyclo_fix existe et que psql est installé.');
    return;
  }

  section('Disponibilité, pages et documentation');
  let health;
  try {
    health = await request('/health');
    networkAvailable = true;
  } catch (error) {
    check('serveur API accessible', false, `${ORIGIN} ne répond pas (${error.message})`);
    console.log('Démarrez le serveur avec npm start, puis relancez npm run verifier.');
    return;
  }
  check('GET /api/health répond OK', health.status === 200 && health.json?.status === 'ok', info(health));

  const pages = [
    ['/', 'Bienvenue sur Cyclo'],
    ['/register', 'Créer un compte'],
    ['/login', 'Connexion'],
    ['/forgot', 'Mot de passe oublié'],
  ];
  for (const [pathname, expectedText] of pages) {
    try {
      const response = await fetch(`${ORIGIN}${pathname}`, { redirect: 'manual' });
      const html = await response.text();
      check(`GET ${pathname} rend la page EJS`, response.status === 200 && html.includes(expectedText), `HTTP ${response.status}`);
    } catch (error) {
      check(`GET ${pathname} rend la page EJS`, false, error.message);
    }
  }
  for (const pathname of ['/account', '/change-password']) {
    try {
      const response = await fetch(`${ORIGIN}${pathname}`, { redirect: 'manual' });
      const location = response.headers.get('location') || '';
      check(`GET ${pathname} sans session redirige côté serveur vers la connexion`,
          response.status === 302 && location.startsWith('/login?next='),
          `HTTP ${response.status}, Location=${location}`);
    } catch (error) {
      check(`GET ${pathname} sans session redirige côté serveur vers la connexion`, false, error.message);
    }
  }
  try {
    const response = await fetch(`${ORIGIN}/api-docs/`);
    const html = await response.text();
    check('GET /api-docs affiche Swagger UI', response.status === 200 && /swagger-ui/i.test(html), `HTTP ${response.status}`);
  } catch (error) {
    check('GET /api-docs affiche Swagger UI', false, error.message);
  }

  const apiPaths = [
    '/health', '/auth/register', '/auth/login', '/auth/logout', '/auth/me',
    '/auth/change-password', '/auth/forgot', '/auth/reset', '/auth/karim/code'
  ];
  check('OpenAPI décrit toutes les routes de données', apiPaths.every(route => swagger.paths[route]), 'route manquante dans docs/swagger.js');
  check('Swagger configure la clé x-api-key de Karim',
      swagger.components.securitySchemes.apiKeyAuth?.name === 'x-api-key'
      && JSON.stringify(swagger.paths['/auth/karim/code']?.get?.security) === JSON.stringify([{ apiKeyAuth: [] }]),
      'sécurité API key absente de la route Karim');

  const clientAuth = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
  const headerTemplate = fs.readFileSync(path.join(__dirname, '../views/header.ejs'), 'utf8');
  const loginTemplate = fs.readFileSync(path.join(__dirname, '../views/login.ejs'), 'utf8');
  const registerTemplate = fs.readFileSync(path.join(__dirname, '../views/register.ejs'), 'utf8');
  check('interface utilise le cookie de session sans stockage accessible au JavaScript',
      clientAuth.includes("credentials: 'same-origin'")
      && !clientAuth.includes('sessionStorage')
      && !clientAuth.includes('localStorage'), 'stockage navigateur inattendu');
  check('menu partagé vérifie la session et affiche un échec réseau',
      headerTemplate.includes('id="logout"') && headerTemplate.includes('Impossible de vérifier la session')
      && headerTemplate.includes("api('/api/auth/me'") && headerTemplate.includes('result.status === 401'),
      'déconnexion, état de session ou retour d’erreur absent');
  check('connexion conserve la redirection demandée après authentification',
      loginTemplate.includes("safeNext('/account')"), 'redirection sûre absente');
  check('inscription confirme les mots de passe et garde les autres champs après erreur',
      registerTemplate.includes('name="confirm_password"') && registerTemplate.includes('clearPasswords(form)'),
      'confirmation ou effacement ciblé des mots de passe absent');

  section('Accès et validations de compte');
  const noToken = await request('/auth/me');
  const noTokenLogout = await request('/auth/logout', { method: 'POST' });
  check('GET /auth/me sans jeton est refusé', noToken.status === 401, info(noToken));
  check('POST /auth/logout sans jeton est refusé', noTokenLogout.status === 401, info(noTokenLogout));

  const missing = await request('/auth/register', { method: 'POST', body: {} });
  check('inscription avec champs manquants : 400', missing.status === 400, info(missing));
  const invalidEmail = await request('/auth/register', { method: 'POST', body: registration('pas-un-email') });
  check('inscription avec email invalide : 400', invalidEmail.status === 400, info(invalidEmail));
  const doubleDotEmail = await request('/auth/register', { method: 'POST', body: registration(BAD_DOUBLE_DOT_EMAIL) });
  check('inscription avec doubles points dans le domaine : 400', doubleDotEmail.status === 400, info(doubleDotEmail));
  const nonStringField = await request('/auth/register', { method: 'POST', body: registration(EMAIL, { first_name: {} }) });
  check('inscription avec champ JSON non-chaîne : 400', nonStringField.status === 400, info(nonStringField));
  const shortPassword = await request('/auth/register', {
    method: 'POST', body: registration(EMAIL, { password: 'Ab1234567', confirm_password: 'Ab1234567' })
  });
  check('mot de passe trop court : 400', shortPassword.status === 400, info(shortPassword));
  const tooLongPassword = 'A'.repeat(256) + '1';
  const longPassword = await request('/auth/register', {
    method: 'POST', body: registration(EMAIL, { password: tooLongPassword, confirm_password: tooLongPassword })
  });
  check('mot de passe dépassant 256 caractères : 400', longPassword.status === 400, info(longPassword));
  const noDigit = await request('/auth/register', {
    method: 'POST', body: registration(EMAIL, { password: 'LongPassword', confirm_password: 'LongPassword' })
  });
  check('mot de passe sans chiffre : 400', noDigit.status === 400, info(noDigit));
  const mismatch = await request('/auth/register', {
    method: 'POST', body: registration(EMAIL, { confirm_password: 'Different2026!' })
  });
  check('confirmation de mot de passe différente : 400', mismatch.status === 400, info(mismatch));
  const longName = await request('/auth/register', {
    method: 'POST', body: registration(EMAIL, { first_name: 'A'.repeat(101) })
  });
  check('prénom trop long : 400', longName.status === 400, info(longName));

  let registrationResult;
  try {
    registrationResult = await request('/auth/register', {
      method: 'POST', body: registration(EMAIL.toUpperCase())
    });
  } catch (error) {
    check('inscription valide crée le compte et connecte le client', false, error.message);
  }
  const sessionCookie = cookieFromResponse(registrationResult);
  const tokenA = tokenFromCookie(sessionCookie);
  const userId = registrationResult?.json?.user?.id;
  check('inscription valide crée le compte et connecte le client',
      registrationResult?.status === 201 && Boolean(tokenA)
      && !Object.hasOwn(registrationResult.json ?? {}, 'token')
      && registrationResult.json.user.email === EMAIL,
      info(registrationResult));
  check('inscription pose un cookie HttpOnly limité à deux heures',
      Boolean(sessionCookie)
      && registrationResult?.headers.get('set-cookie')?.includes('HttpOnly')
      && registrationResult?.headers.get('set-cookie')?.includes('SameSite=Lax')
      && registrationResult?.headers.get('set-cookie')?.includes('Max-Age=7200'),
      registrationResult?.headers.get('set-cookie') || 'Set-Cookie absent');

  if (!tokenA || !userId) {
    console.log('Les tests dépendant du compte sont ignorés faute de compte de vérification créé.');
    return;
  }

  const duplicate = await request('/auth/register', { method: 'POST', body: registration(EMAIL.toUpperCase()) });
  check('email déjà utilisé, quelle que soit sa casse : 409 avec le message prévu',
      duplicate.status === 409 && duplicate.json?.message === 'Un compte existe déjà avec cet email.', info(duplicate));

  const storedUser = await pool.query('SELECT password_hash, email FROM users WHERE id = $1', [userId]);
  const storedHash = storedUser.rows[0]?.password_hash || '';
  check('email normalisé et mot de passe stocké avec Argon2id',
      storedUser.rows[0]?.email === EMAIL
      && /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/.test(storedHash)
      && await argon2.verify(storedHash, PASSWORD),
      'valeurs attendues absentes en base');

  const digestA = crypto.createHash('sha256').update(tokenA).digest('hex');
  const sessionA = await pool.query('SELECT id, EXTRACT(EPOCH FROM (expires_at - created_at)) AS seconds FROM sessions WHERE id = $1', [digestA]);
  check('jeton non stocké en clair et session expirant après deux heures',
      sessionA.rowCount === 1 && sessionA.rows[0].id !== tokenA && Math.abs(Number(sessionA.rows[0].seconds) - 7200) < 2,
      'empreinte ou durée de session incorrecte');

  const profile = await request('/auth/me', { cookie: sessionCookie });
  check('le compte affiche prénom, nom, email et date de création',
      profile.status === 200 && profile.json?.first_name === 'Test' && profile.json?.last_name === 'CycloFix'
      && profile.json?.email === EMAIL && Boolean(profile.json?.created_at), info(profile));
  check('réponse privée API marquée no-store', profile.headers.get('cache-control') === 'no-store',
      `Cache-Control=${profile.headers.get('cache-control')}`);
  const cookieProfile = await request('/auth/me', { cookie: sessionCookie });
  check('le cookie authentifie les requêtes navigateur vers l’API',
      Boolean(sessionCookie) && cookieProfile.status === 200 && cookieProfile.json?.email === EMAIL,
      info(cookieProfile));
  for (const [pathname, expectedText] of [['/account', 'Mon compte'], ['/change-password', 'Changer le mot de passe']]) {
    const response = await fetch(`${ORIGIN}${pathname}`, {
      headers: { Cookie: sessionCookie },
      redirect: 'manual'
    });
    const html = await response.text();
    check(`GET ${pathname} avec une session valide affiche la page protégée`,
        response.status === 200 && html.includes(expectedText)
        && response.headers.get('cache-control') === 'no-store',
        `HTTP ${response.status}`);
  }
  const invalidToken = await request('/auth/me', { cookie: `cyclo_fix_session=${'00'.repeat(32)}` });
  check('jeton aléatoire inconnu : 401', invalidToken.status === 401, info(invalidToken));

  section('Connexion, sessions multiples et expiration');
  const unknownStart = performance.now();
  const unknownLogin = await request('/auth/login', { method: 'POST', body: { email: UNKNOWN_EMAIL, password: PASSWORD } });
  const unknownDuration = performance.now() - unknownStart;
  const wrongStart = performance.now();
  const wrongLogin = await request('/auth/login', { method: 'POST', body: { email: EMAIL, password: 'WrongPassword2026!' } });
  const wrongDuration = performance.now() - wrongStart;
  const longLogin = await request('/auth/login', { method: 'POST', body: { email: EMAIL, password: tooLongPassword } });
  check('email absent, mauvais mot de passe et mot de passe trop long donnent le même statut/message',
      unknownLogin.status === 401 && wrongLogin.status === 401 && longLogin.status === 401
      && unknownLogin.json?.message === 'Email ou mot de passe incorrect.'
      && wrongLogin.json?.message === unknownLogin.json?.message
      && longLogin.json?.message === unknownLogin.json?.message,
      `${info(unknownLogin)} / ${info(wrongLogin)} / ${info(longLogin)}`);
  check('les deux refus ont le délai minimum commun', unknownDuration >= 245 && wrongDuration >= 245,
      `${Math.round(unknownDuration)} ms / ${Math.round(wrongDuration)} ms`);

  const loginResult = await request('/auth/login', {
    method: 'POST', body: { email: EMAIL.toUpperCase(), password: PASSWORD }
  });
  const loginCookie = cookieFromResponse(loginResult);
  const tokenB = tokenFromCookie(loginCookie);
  check('connexion avec email en majuscules réussie', loginResult.status === 200
      && Boolean(tokenB) && !Object.hasOwn(loginResult.json ?? {}, 'token'), info(loginResult));
  check('connexion pose le cookie de session pour le navigateur',
      Boolean(loginCookie) && loginResult.headers.get('set-cookie')?.includes('HttpOnly'),
      loginResult.headers.get('set-cookie') || 'Set-Cookie absent');
  check('la connexion ouvre une deuxième session indépendante',
      Boolean(tokenB) && tokenB !== tokenA && (await pool.query('SELECT id FROM sessions WHERE user_id = $1', [userId])).rowCount === 2,
      'deux sessions distinctes attendues');

  const expiredLogin = await request('/auth/login', {
    method: 'POST', body: { email: EMAIL, password: PASSWORD }
  });
  const tokenExpired = tokenFromCookie(cookieFromResponse(expiredLogin));
  if (tokenExpired) {
    const expiredDigest = crypto.createHash('sha256').update(tokenExpired).digest('hex');
    await pool.query(
        "UPDATE sessions SET created_at = NOW() - INTERVAL '3 hours', expires_at = NOW() - INTERVAL '1 second' WHERE id = $1",
        [expiredDigest]
    );
  }
  const expiredCookie = cookieFromResponse(expiredLogin);
  const expiredResult = await request('/auth/me', { cookie: expiredCookie });
  check('une session expirée est refusée par le serveur', Boolean(tokenExpired) && expiredResult.status === 401, info(expiredResult));

  section('Changement de mot de passe');
  await request('/auth/forgot', { method: 'POST', body: { email: EMAIL } });
  const codeBeforeChange = await pool.query('SELECT 1 FROM password_reset_codes WHERE user_id = $1', [userId]);

  const changePayload = {
    current_password: PASSWORD,
    new_password: CHANGED_PASSWORD,
    confirm_password: CHANGED_PASSWORD
  };
  const badCurrent = await request('/auth/change-password', {
    method: 'POST', cookie: sessionCookie, body: { ...changePayload, current_password: 'WrongPassword2026!' }
  });
  check('mot de passe actuel incorrect : 400', badCurrent.status === 400, info(badCurrent));
  const weakNew = await request('/auth/change-password', {
    method: 'POST', cookie: sessionCookie,
    body: { ...changePayload, new_password: 'NoDigitsHere', confirm_password: 'NoDigitsHere' }
  });
  check('nouveau mot de passe sans chiffre : 400', weakNew.status === 400, info(weakNew));
  const mismatchNew = await request('/auth/change-password', {
    method: 'POST', cookie: sessionCookie, body: { ...changePayload, confirm_password: 'OtherPassword2027!' }
  });
  check('confirmation du nouveau mot de passe différente : 400', mismatchNew.status === 400, info(mismatchNew));

  const changed = await request('/auth/change-password', { method: 'POST', cookie: sessionCookie, body: changePayload });
  check('changement valide : 200', changed.status === 200, info(changed));
  const codeAfterChange = await pool.query('SELECT 1 FROM password_reset_codes WHERE user_id = $1', [userId]);
  check('changer le mot de passe invalide tout code de réinitialisation actif',
      codeBeforeChange.rowCount === 1 && codeAfterChange.rowCount === 0,
      'le code actif aurait dû être supprimé');
  const currentSession = await request('/auth/me', { cookie: sessionCookie });
  const otherSession = await request('/auth/me', { cookie: loginCookie });
  check('la session courante reste active et les autres sont fermées',
      currentSession.status === 200 && otherSession.status === 401, `${info(currentSession)} / ${info(otherSession)}`);
  const oldPasswordLogin = await request('/auth/login', { method: 'POST', body: { email: EMAIL, password: PASSWORD } });
  check('ancien mot de passe refusé après changement', oldPasswordLogin.status === 401, info(oldPasswordLogin));
  const newPasswordLogin = await request('/auth/login', { method: 'POST', body: { email: EMAIL, password: CHANGED_PASSWORD } });
  const newPasswordCookie = cookieFromResponse(newPasswordLogin);
  const tokenC = tokenFromCookie(cookieFromResponse(newPasswordLogin));
  check('nouveau mot de passe accepté', newPasswordLogin.status === 200
      && Boolean(tokenC) && !Object.hasOwn(newPasswordLogin.json ?? {}, 'token'), info(newPasswordLogin));

  const logout = await request('/auth/logout', { method: 'POST', cookie: sessionCookie });
  const loggedOut = await request('/auth/me', { cookie: sessionCookie });
  const stillConnected = await request('/auth/me', { cookie: newPasswordCookie });
  check('déconnexion révoque le jeton copié et garde l’autre session active',
      logout.status === 200 && loggedOut.status === 401 && stillConnected.status === 200,
      `${info(logout)} / ${info(loggedOut)} / ${info(stillConnected)}`);
  check('déconnexion efface aussi le cookie du navigateur',
      /expires=.*1970/i.test(logout.headers.get('set-cookie') || ''),
      logout.headers.get('set-cookie') || 'Set-Cookie absent');

  section('Mot de passe oublié, discrétion, expiration et Karim');
  const expectedForgotMessage = 'Si un compte existe avec cet email, un code a été créé. Appelez-nous au 03 84 00 00 00.';
  const forgotUnknownStart = performance.now();
  const forgotUnknown = await request('/auth/forgot', { method: 'POST', body: { email: UNKNOWN_EMAIL } });
  const forgotUnknownDuration = performance.now() - forgotUnknownStart;
  const forgotKnownStart = performance.now();
  const forgotKnown = await request('/auth/forgot', { method: 'POST', body: { email: EMAIL } });
  const forgotKnownDuration = performance.now() - forgotKnownStart;
  check('demande de code pour une adresse inconnue répond 200 avec le message exact',
      forgotUnknown.status === 200
      && forgotUnknown.json?.message === expectedForgotMessage
      && forgotKnown.json?.message === expectedForgotMessage,
      `${info(forgotUnknown)} / ${info(forgotKnown)}`);
  check('demandes de récupération ont le délai minimum commun',
      forgotUnknownDuration >= 245 && forgotKnownDuration >= 245,
      `${Math.round(forgotUnknownDuration)} ms / ${Math.round(forgotKnownDuration)} ms`);

  const badKey = await request(`/auth/karim/code?email=${encodeURIComponent(EMAIL)}`, { headers: { 'x-api-key': 'mauvaise-cle' } });
  check('clé Karim incorrecte : 403', badKey.status === 403, info(badKey));
  const missingKarimEmail = await request('/auth/karim/code', {
    headers: { 'x-api-key': process.env.API_KEY || '' }
  });
  check('clé Karim correcte mais email absent : 400', missingKarimEmail.status === 400, info(missingKarimEmail));
  const invalidKarimEmail = await request(`/auth/karim/code?email=${encodeURIComponent(BAD_DOUBLE_DOT_EMAIL)}`, {
    headers: { 'x-api-key': process.env.API_KEY || '' }
  });
  check('clé Karim correcte mais email invalide : 400', invalidKarimEmail.status === 400, info(invalidKarimEmail));
  const unknownKey = await request(`/auth/karim/code?email=${encodeURIComponent(UNKNOWN_EMAIL)}`, {
    headers: { 'x-api-key': process.env.API_KEY || '' }
  });
  check('clé Karim correcte mais compte inconnu : 404 sans code', unknownKey.status === 404, info(unknownKey));

  async function getResetRecord() {
    return (await pool.query(
        'SELECT prc.code, prc.created_at, prc.expires_at, prc.failed_attempts FROM password_reset_codes prc JOIN users u ON u.id = prc.user_id WHERE u.id = $1',
        [userId]
    )).rows[0];
  }
  async function readKarimCode(email = EMAIL) {
    return request(`/auth/karim/code?email=${encodeURIComponent(email)}`, {
      headers: { 'x-api-key': process.env.API_KEY || '' }
    });
  }

  let resetRecord = await getResetRecord();
  let karim = await readKarimCode(EMAIL.toUpperCase());
  check('Karim récupère le code actif et son expiration, email insensible à la casse',
      Boolean(resetRecord) && karim.status === 200 && karim.json?.code === resetRecord.code
      && Boolean(karim.json?.expires_at) && new Date(karim.json.expires_at) > new Date(), info(karim));
  if (resetRecord) {
    const lifetime = (new Date(resetRecord.expires_at) - new Date(resetRecord.created_at)) / 1000;
    check('le code est stocké en base et expire après 15 minutes', Math.abs(lifetime - 900) < 2,
        `${Math.round(lifetime)} secondes`);
  } else {
    check('le code est stocké en base et expire après 15 minutes', false, 'ligne de récupération absente');
  }

  const wrongConfirmBefore = resetRecord?.failed_attempts;
  const wrongConfirm = await request('/auth/reset', {
    method: 'POST', body: resetBody(EMAIL, resetRecord?.code || '000000', RECOVERED_PASSWORD, 'Different2028!')
  });
  const wrongConfirmAfter = await getResetRecord();
  check('confirmation de réinitialisation incorrecte : 400 sans consommer le code',
      wrongConfirm.status === 400 && wrongConfirmAfter?.failed_attempts === wrongConfirmBefore, info(wrongConfirm));

  if (resetRecord) {
    await pool.query(
        "UPDATE password_reset_codes SET created_at = NOW() - INTERVAL '3 hours', expires_at = NOW() - INTERVAL '1 second' WHERE user_id = $1",
        [userId]
    );
    const expiredCode = await request('/auth/reset', { method: 'POST', body: resetBody(EMAIL, resetRecord.code) });
    const expiredKarim = await readKarimCode();
    check('code expiré : même refus générique et inaccessible à Karim',
        expiredCode.status === 400 && expiredCode.json?.message === 'Code invalide.' && expiredKarim.status === 404,
        `${info(expiredCode)} / ${info(expiredKarim)}`);
  }

  const reissued = await request('/auth/forgot', { method: 'POST', body: { email: EMAIL } });
  resetRecord = await getResetRecord();
  check('nouvelle demande recrée un code actif', reissued.status === 200 && Boolean(resetRecord), info(reissued));
  const priorCode = resetRecord?.code;
  const priorCreatedAt = resetRecord?.created_at && new Date(resetRecord.created_at).getTime();
  await request('/auth/forgot', { method: 'POST', body: { email: EMAIL.toUpperCase() } });
  resetRecord = await getResetRecord();
  check('redemander un code remplace la ligne et réinitialise les essais',
      Boolean(resetRecord) && new Date(resetRecord.created_at).getTime() > priorCreatedAt && resetRecord.failed_attempts === 0,
      'date de création ou compteur non réinitialisé');

  if (priorCode && resetRecord && priorCode !== resetRecord.code) {
    const staleCode = await request('/auth/reset', { method: 'POST', body: resetBody(EMAIL, priorCode) });
    check('le code précédent ne fonctionne plus après une nouvelle demande',
        staleCode.status === 400 && staleCode.json?.message === 'Code invalide.', info(staleCode));
  } else {
    check('nouvelle demande enregistrée même en cas de collision aléatoire du code',
        Boolean(resetRecord) && new Date(resetRecord.created_at).getTime() > priorCreatedAt,
        'nouvelle demande non enregistrée');
  }

  resetRecord = await getResetRecord();
  const badCode = String((Number(resetRecord?.code || '0') + 1) % 1_000_000).padStart(6, '0');
  const startingAttempts = resetRecord?.failed_attempts || 0;
  let genericFailure = true;
  for (let attempt = startingAttempts; attempt < 5; attempt += 1) {
    const result = await request('/auth/reset', { method: 'POST', body: resetBody(EMAIL, badCode) });
    genericFailure = genericFailure && result.status === 400 && result.json?.message === 'Code invalide.';
  }
  const removedAfterFailures = await getResetRecord();
  check('cinq codes erronés donnent le même refus et invalident le code',
      genericFailure && !removedAfterFailures, 'code encore présent ou message différent');
  const karimAfterFailures = await readKarimCode();
  check('Karim ne peut plus lire le code après cinq erreurs', karimAfterFailures.status === 404, info(karimAfterFailures));

  await request('/auth/forgot', { method: 'POST', body: { email: EMAIL } });
  resetRecord = await getResetRecord();
  const raceCode = resetRecord?.code;
  const race = await Promise.all([
    request('/auth/reset', { method: 'POST', body: resetBody(EMAIL.toUpperCase(), raceCode || '000000') }),
    request('/auth/reset', { method: 'POST', body: resetBody(EMAIL, raceCode || '000000') })
  ]);
  const winner = race.find(result => result.status === 200);
  const successes = race.filter(result => result.status === 200).length;
  const refusals = race.filter(result => result.status === 400 && result.json?.message === 'Code invalide.').length;
  check('deux réinitialisations simultanées : le code ne réussit qu’une fois avec le message exact',
      Boolean(raceCode) && successes === 1 && refusals === 1
      && winner?.json?.message === 'Mot de passe changé, connectez-vous.',
      race.map(result => info(result)).join(' / '));
  const usedCode = await request('/auth/reset', { method: 'POST', body: resetBody(EMAIL, raceCode || '000000') });
  check('réutiliser un code consommé donne le même refus générique',
      usedCode.status === 400 && usedCode.json?.message === 'Code invalide.', info(usedCode));
  const codeAfterSuccess = await getResetRecord();
  check('code supprimé après utilisation', !codeAfterSuccess, 'le code est encore en base');

  const oldSessionAfterReset = await request('/auth/me', { cookie: newPasswordCookie });
  const loggedOutSessionAfterReset = await request('/auth/me', { cookie: sessionCookie });
  check('réinitialiser le mot de passe ferme toutes les sessions',
      Boolean(tokenC) && oldSessionAfterReset.status === 401 && loggedOutSessionAfterReset.status === 401,
      `${info(oldSessionAfterReset)} / ${info(loggedOutSessionAfterReset)}`);
  const oldPasswordAfterReset = await request('/auth/login', { method: 'POST', body: { email: EMAIL, password: CHANGED_PASSWORD } });
  const recoveredLogin = await request('/auth/login', { method: 'POST', body: { email: EMAIL, password: RECOVERED_PASSWORD } });
  const recoveredCookie = cookieFromResponse(recoveredLogin);
  const recoveredToken = tokenFromCookie(recoveredCookie);
  check('après réinitialisation, seul le nouveau mot de passe permet de se connecter',
      oldPasswordAfterReset.status === 401 && recoveredLogin.status === 200
      && Boolean(recoveredToken) && !Object.hasOwn(recoveredLogin.json ?? {}, 'token'),
      `${info(oldPasswordAfterReset)} / ${info(recoveredLogin)}`);
  if (recoveredToken) {
    const finalLogout = await request('/auth/logout', { method: 'POST', cookie: recoveredCookie });
    check('déconnexion finale confirmée', finalLogout.status === 200, info(finalLogout));
  }
}

async function cleanup() {
  if (!testEmails.length) return;
  try {
    const result = await pool.query('DELETE FROM users WHERE email = ANY($1::text[])', [testEmails]);
    if (result.rowCount) console.log(`\nNettoyage : ${result.rowCount} compte(s) de vérification supprimé(s).`);
  } catch (error) {
    console.log(`\nNettoyage DB non effectué : ${error.message}`);
  }
}

(async () => {
  try {
    await main();
  } catch (error) {
    failed += 1;
    console.error(`\nERREUR du vérificateur : ${error.stack || error.message}`);
  } finally {
    if (networkAvailable) await cleanup();
    try { await pool.end(); } catch { /* pool non connecté */ }
    console.log(`\nRésultat : ${passed} réussie(s), ${failed} échec(s).`);
    if (failed) process.exitCode = 1;
  }
})();
