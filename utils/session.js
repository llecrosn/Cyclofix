const crypto = require('crypto');

const SESSION_COOKIE = 'cyclo_fix_session';
const SESSION_MAX_AGE_MS = 2 * 60 * 60 * 1000;

function getCookieToken(req) {
  const cookies = req.headers.cookie || '';
  for (const part of cookies.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0 || part.slice(0, separator).trim() !== SESSION_COOKIE) continue;
    return part.slice(separator + 1).trim() || null;
  }
  return null;
}

function digestSessionToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/'
  };
}

function setSessionCookie(res, token) {
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions(), maxAge: SESSION_MAX_AGE_MS });
}

function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE, cookieOptions());
}

module.exports = {
  SESSION_COOKIE,
  SESSION_MAX_AGE_MS,
  getCookieToken,
  digestSessionToken,
  setSessionCookie,
  clearSessionCookie
};
