const express = require('express');
const path = require('path');
const swaggerUi = require('swagger-ui-express');
const swaggerSpec = require('./docs/swagger');

const routes = require('./routes');

const isApiPath = (req) => req.path === '/api' || req.path.startsWith('/api/');
const isApiDocsPath = (req) => req.path === '/api-docs' || req.path.startsWith('/api-docs/');

const app = express();
app.disable('x-powered-by');



app.get('/', (req, res) => res.render('index'));
app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
app.use('/api', routes);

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
