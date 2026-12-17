const path = require('path');
const swaggerJsdoc = require('swagger-jsdoc');

const options = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Cyclo\'Fix API',
      version: '1.0.0',
      description: 'API du service d\'authentification et d\'espace client Cyclo\'Fix. Connectez-vous depuis cette page pour recevoir le cookie de session HttpOnly, envoyé automatiquement aux routes protégées. Pour l\'outil de Karim, renseignez API_KEY dans apiKeyAuth.'
    },
    servers: [{ url: '/api', description: 'API' }],
    components: {
      securitySchemes: {
        apiKeyAuth: { type: 'apiKey', in: 'header', name: 'x-api-key' },
        sessionCookie: {
          type: 'apiKey',
          in: 'cookie',
          name: 'cyclo_fix_session',
          description: 'Cookie HttpOnly posé après connexion ou inscription et envoyé automatiquement par le navigateur.'
        }
      },
      schemas: {
        Error: {
          type: 'object', required: ['message'],
          properties: { message: { type: 'string', example: 'Erreur serveur.' } }
        },
        User: {
          type: 'object', required: ['id', 'first_name', 'last_name', 'email', 'created_at'],
          properties: {
            id: { type: 'integer', example: 1 },
            first_name: { type: 'string', example: 'Alice' },
            last_name: { type: 'string', example: 'Martin' },
            email: { type: 'string', format: 'email' },
            created_at: { type: 'string', format: 'date-time' }
          }
        },
        AuthResponse: {
          type: 'object', required: ['user'],
          properties: {
            user: { $ref: '#/components/schemas/User' }
          }
        },
        MessageResponse: {
          type: 'object', required: ['message'],
          properties: { message: { type: 'string' } }
        },
        ResetCodeResponse: {
          type: 'object', required: ['code', 'expires_at'],
          properties: {
            code: { type: 'string', pattern: '^[0-9]{6}$', example: '012345' },
            expires_at: { type: 'string', format: 'date-time' }
          }
        }
      }
    }
  },
  apis: [path.join(__dirname, '../routes/*.js'), path.join(__dirname, '../controllers/*.js')]
};

module.exports = swaggerJsdoc(options);
