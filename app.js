const express = require('express');
const path = require('path');
const swaggerUi = require('swagger-ui-express');
const swaggerSpec = require('./docs/swagger');
const verifierAccesPage = require('./middlewares/pageAuth');
const { getCookieToken } = require('./utils/session');
const { sessionExists } = require('./services/session.service');

const routes = require('./routes');

const isApiPath = (req) => req.path === '/api' || req.path.startsWith('/api/');
const isApiDocsPath = (req) => req.path === '/api-docs' || req.path.startsWith('/api-docs/');

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'X-Frame-Options': 'DENY'
  });
  next();
});

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(express.json({ limit: '16kb' }));

app.use(express.static(path.join(__dirname, 'public')));

// Pages HTML : jamais de cache, pour que le bouton « Retour » du navigateur
// ne réaffiche pas l'espace client après une déconnexion.
app.use((req, res, next) => {
  if (!isApiDocsPath(req)) res.set('Cache-Control', 'no-store');
  next();
});

// Le menu (header.ejs) lit res.locals.hasSessionCookie : on la met à true
// seulement si la session existe en base et n'a pas expiré.
async function detecterSession(req, res, next) {
  res.locals.hasSessionCookie = false;
  if (isApiPath(req) || isApiDocsPath(req)) return next();
  const token = getCookieToken(req);
  if (!token) return next();
  try {
    res.locals.hasSessionCookie = await sessionExists(token);
  } catch (err) {
    console.error('Vérification de session (menu) impossible :', err.message);
  }
  next();
}
app.use(detecterSession);

app.get('/', (req, res) => res.render('index'));
app.get('/health', (req, res) => res.json({ status: 'ok' }));
app.get('/register', (req, res) => res.render('register'));
app.get('/login', (req, res) => res.render('login'));
app.get('/forgot', (req, res) => res.render('forgot'));
app.get('/account', verifierAccesPage, (req, res) => res.render('account'));
app.get('/change-password', verifierAccesPage, (req, res) => res.render('change-password'));

app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
}, routes);

// 404
app.use('/api', (req, res) => {
  res.status(404).json({ message: 'Ressource introuvable.' });
});
app.use((req, res) => {
  res.status(404).type('html').send(
      '<!doctype html><html lang="fr"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<title>Page introuvable</title></head><body>' +
      '<h1>Page introuvable</h1><p><a href="/">Retour à l\'accueil</a></p></body></html>'
  );
});

// Erreurs
app.use((err, req, res, next) => {
  let status = err.status || err.statusCode || 500;
  let message;

  if (err.type === 'entity.parse.failed') {
    status = 400;
    message = 'Requête invalide.';
  } else if (err.type === 'entity.too.large') {
    status = 413;
    message = 'Requête trop volumineuse.';
  } else if (status < 500) {
    message = err.message;
  } else {
    console.error(err.stack);
    message = 'Erreur interne du serveur.';
  }

  if (isApiPath(req)) {
    return res.status(status).json({ message });
  }
  res.status(status).type('html').send(
      '<!doctype html><html lang="fr"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<title>Erreur</title></head><body><h1>Erreur</h1>' +
      '<p>' + (status < 500 ? 'Requête invalide.' : 'Erreur interne du serveur.') + '</p>' +
      '<p><a href="/">Retour à l\'accueil</a></p></body></html>'
  );
});

module.exports = app;
