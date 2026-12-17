const { authenticateSession } = require('../services/session.service');
const { getCookieToken, clearSessionCookie } = require('../utils/session');

async function verifierSession(req, res, next) {
  const token = getCookieToken(req);
  if (!token || !/^[a-f0-9]{64}$/i.test(token)) {
    if (token) clearSessionCookie(res);
    return res.status(401).json({ message: 'Vous devez être connecté.' });
  }

  try {
    const session = await authenticateSession(token);
    if (!session) {
      clearSessionCookie(res);
      return res.status(401).json({ message: 'Connexion expirée, reconnectez-vous.' });
    }
    req.user = session.user;
    req.sessionId = session.sessionId;
    return next();
  } catch (error) {
    return next(error);
  }
}

module.exports = verifierSession;
