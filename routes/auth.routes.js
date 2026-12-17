const express = require('express');
const verifierSession = require('../middlewares/auth');
const router = express.Router();
const { inscrire, connecter, deconnecter, profilClient, changerMotDePasse, demanderReinitialisation, reinitialiserMotDePasse, lireCodeKarim } = require('../controllers/auth.controller');

/**
 * @openapi
 * /auth/register:
 *   post:
 *     summary: Créer un compte client
 *     description: L'email est insensible à la casse. Le mot de passe doit avoir entre 10 et 256 caractères et contenir un chiffre. Une session est créée après l'inscription.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [first_name, last_name, email, password, confirm_password]
 *             properties:
 *               first_name: { type: string, minLength: 1, maxLength: 100, example: Alice }
 *               last_name: { type: string, minLength: 1, maxLength: 100, example: Martin }
 *               email: { type: string, format: email, maxLength: 255 }
 *               password: { type: string, minLength: 10, maxLength: 256, pattern: '.*[0-9].*' }
 *               confirm_password: { type: string, format: password, maxLength: 256 }
 *     responses:
 *       201:
 *         description: Compte créé et client connecté
 *         headers:
 *           Set-Cookie:
 *             description: Cookie de session HttpOnly valable deux heures pour les pages du site
 *             schema: { type: string }
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/AuthResponse' }
 *       400:
 *         description: Champ manquant, nom trop long, email invalide, mots de passe différents ou mot de passe non conforme
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       409:
 *         description: Un compte existe déjà avec cet email
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       500:
 *         description: Erreur serveur lors de la création du compte ou de la session
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.post('/register', inscrire);

/**
 * @openapi
 * /auth/login:
 *   post:
 *     summary: Ouvrir une session client
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, password]
 *             properties:
 *               email: { type: string, format: email, maxLength: 255 }
 *               password: { type: string, format: password, maxLength: 256 }
 *     responses:
 *       200:
 *         description: Session créée
 *         headers:
 *           Set-Cookie:
 *             description: Cookie de session HttpOnly valable deux heures pour les pages du site
 *             schema: { type: string }
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/AuthResponse' }
 *       400:
 *         description: Champs manquants
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       401:
 *         description: Email ou mot de passe incorrect
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       500:
 *         description: Erreur serveur lors de la connexion
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.post('/login', connecter);

/**
 * @openapi
 * /auth/logout:
 *   post:
 *     summary: Déconnexion
 *     security:
 *       - sessionCookie: []
 *     responses:
 *       200:
 *         description: Session invalidée
 *         headers:
 *           Set-Cookie:
 *             description: Efface le cookie de session du navigateur
 *             schema: { type: string }
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/MessageResponse' }
 *       401:
 *         description: Session absente, invalide ou expirée
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       500:
 *         description: Erreur lors de l'invalidation de la session
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.post('/logout', verifierSession, deconnecter);

/**
 * @openapi
 * /auth/me:
 *   get:
 *     summary: Profil de l'utilisateur connecté
 *     security:
 *       - sessionCookie: []
 *     responses:
 *       200:
 *         description: Profil du client connecté
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/User' }
 *       401:
 *         description: Session absente, invalide ou expirée
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       500:
 *         description: Erreur serveur lors du chargement du profil
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.get('/me', verifierSession, profilClient);

/**
 * @openapi
 * /auth/change-password:
 *   post:
 *     summary: Changer le mot de passe du client connecté
 *     description: Demande le mot de passe actuel et un nouveau mot de passe d'entre 10 et 256 caractères contenant un chiffre. Les autres sessions et tout code de réinitialisation actif sont fermés, la session courante reste active.
 *     security:
 *       - sessionCookie: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [current_password, new_password, confirm_password]
 *             properties:
 *               current_password: { type: string, format: password, maxLength: 256 }
 *               new_password: { type: string, format: password, minLength: 10, maxLength: 256, pattern: '.*[0-9].*' }
 *               confirm_password: { type: string, format: password, maxLength: 256 }
 *     responses:
 *       200:
 *         description: Mot de passe changé
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/MessageResponse' }
 *       400:
 *         description: Champs manquants, mot de passe actuel incorrect, confirmations différentes ou nouveau mot de passe non conforme
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       401:
 *         description: Session absente, invalide ou expirée
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       500:
 *         description: Erreur serveur lors du changement de mot de passe
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.post('/change-password', verifierSession, changerMotDePasse);

/**
 * @openapi
 * /auth/forgot:
 *   post:
 *     summary: Demander un code de réinitialisation
 *     description: Répond toujours avec le même message, que l'email corresponde ou non à un compte.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email]
 *             properties:
 *               email: { type: string, format: email, maxLength: 255 }
 *     responses:
 *       200:
 *         description: Si un compte existe, un code est créé et valable 15 minutes
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/MessageResponse' }
 *       400:
 *         description: Email manquant ou invalide
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       500:
 *         description: Erreur serveur lors de la création du code
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.post('/forgot', demanderReinitialisation);

/**
 * @openapi
 * /auth/reset:
 *   post:
 *     summary: Réinitialiser le mot de passe avec un code
 *     description: Le code est à six chiffres, valable 15 minutes et ne peut être utilisé qu'une fois. Après cinq codes incorrects, il est invalidé. Toutes les sessions sont fermées après la réinitialisation.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, code, new_password, confirm_password]
 *             properties:
 *               email: { type: string, format: email, maxLength: 255 }
 *               code: { type: string, pattern: '^[0-9]{6}$', example: '012345' }
 *               new_password: { type: string, format: password, minLength: 10, maxLength: 256, pattern: '.*[0-9].*' }
 *               confirm_password: { type: string, format: password, maxLength: 256 }
 *     responses:
 *       200:
 *         description: Mot de passe changé, une nouvelle connexion est nécessaire
 *         headers:
 *           Set-Cookie:
 *             description: Efface le cookie de session du navigateur
 *             schema: { type: string }
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/MessageResponse' }
 *       400:
 *         description: Champs manquants, confirmations différentes, code invalide/expiré/déjà utilisé ou nouveau mot de passe non conforme
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       500:
 *         description: Erreur serveur pendant la réinitialisation
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.post('/reset', reinitialiserMotDePasse);

/**
 * @openapi
 * /auth/karim/code:
 *   get:
 *     summary: Récupérer le code de réinitialisation pour Karim
 *     description: Essayer dans Swagger UI en cliquant sur Authorize et en saisissant la valeur de API_KEY. Le code retourné ne doit être communiqué qu'au client concerné.
 *     security:
 *       - apiKeyAuth: []
 *     parameters:
 *       - in: query
 *         name: email
 *         required: true
 *         description: Email du client
 *         schema: { type: string, format: email, maxLength: 255 }
 *     responses:
 *       200:
 *         description: Code et heure d'expiration
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ResetCodeResponse' }
 *       400:
 *         description: Email manquant ou invalide
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       403:
 *         description: Clé API absente ou incorrecte
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       404:
 *         description: Aucun code encore valide pour cet email
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       500:
 *         description: Erreur serveur lors de la lecture du code
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.get('/karim/code', lireCodeKarim);

module.exports = router;
