const express = require('express');
const router = express.Router();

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


module.exports = router;
