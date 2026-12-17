const express = require('express');
const router = express.Router();
const authRoutes = require('./auth.routes');

/**
 * @openapi
 * /health:
 *   get:
 *     summary: Vérification de santé de l'API
 *     responses:
 *       200:
 *         description: API disponible
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [status]
 *               properties:
 *                 status: { type: string, example: ok }
 */
router.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

router.use('/auth', authRoutes);

module.exports = router;
