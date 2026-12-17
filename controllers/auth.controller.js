const authService = require('../services/auth.service');
const { setSessionCookie, clearSessionCookie } = require('../utils/session');

function sendError(error, res, next) {
  if (Number.isInteger(error.status) && error.status < 500) {
    return res.status(error.status).json({ message: error.message });
  }
  return next(error);
}

async function inscrire(req, res, next) {
  try {
    const { user, token } = await authService.inscrire(req.body);
    setSessionCookie(res, token);
    return res.status(201).json({ user });
  } catch (error) {
    return sendError(error, res, next);
  }
}

async function connecter(req, res, next) {
  try {
    const { user, token } = await authService.connecter(req.body);
    setSessionCookie(res, token);
    return res.json({ user });
  } catch (error) {
    return sendError(error, res, next);
  }
}

async function deconnecter(req, res, next) {
  try {
    await authService.deconnecter(req.sessionId);
    clearSessionCookie(res);
    return res.json({ message: 'Vous êtes déconnecté' });
  } catch (error) {
    return sendError(error, res, next);
  }
}

function profilClient(req, res) {
  return res.json(req.user);
}

async function changerMotDePasse(req, res, next) {
  try {
    await authService.changerMotDePasse(req.user.id, req.sessionId, req.body);
    return res.json({ message: 'Mot de passe changé.' });
  } catch (error) {
    return sendError(error, res, next);
  }
}

async function demanderReinitialisation(req, res, next) {
  try {
    const result = await authService.demanderReinitialisation(req.body);
    return res.json(result);
  } catch (error) {
    return sendError(error, res, next);
  }
}

async function reinitialiserMotDePasse(req, res, next) {
  try {
    const result = await authService.reinitialiserMotDePasse(req.body);
    clearSessionCookie(res);
    return res.json(result);
  } catch (error) {
    return sendError(error, res, next);
  }
}

async function lireCodeKarim(req, res, next) {
  try {
    const result = await authService.lireCodeKarim(req.headers['x-api-key'], req.query.email);
    return res.json(result);
  } catch (error) {
    return sendError(error, res, next);
  }
}

module.exports = {
  inscrire,
  connecter,
  deconnecter,
  profilClient,
  changerMotDePasse,
  demanderReinitialisation,
  reinitialiserMotDePasse,
  lireCodeKarim
};
