const { sessionExists } = require('../services/session.service');
const { getCookieToken, clearSessionCookie } = require('../utils/session');

async function verifierAccesPage(req, res, next) {
  res.set('Cache-Control', 'no-store');
  const token = getCookieToken(req);
  const requestedUrl = req.originalUrl || req.url || '/account';
  const nextPath = encodeURIComponent(requestedUrl);

  if (!token || !/^[a-f0-9]{64}$/i.test(token)) {
    if (token) clearSessionCookie(res);
    return res.redirect(302, `/login?next=${nextPath}`);
  }

  try {
    if (!(await sessionExists(token))) {
      clearSessionCookie(res);
      return res.redirect(302, `/login?msg=expired&next=${nextPath}`);
    }
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = verifierAccesPage;
