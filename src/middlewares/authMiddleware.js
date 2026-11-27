const jwt = require('jsonwebtoken');

/**
 * Middleware que valida el token JWT en el header Authorization: Bearer <token>.
 */
function verifyJWT(req, res, next) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Token no proporcionado. Usa Authorization: Bearer <token>' });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({ error: 'Token vacío' });
  }

  try {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
      return res.status(500).json({ error: 'JWT_SECRET no configurado en el servidor' });
    }
    const decoded = jwt.verify(token, secret);
    req.admin = decoded;
    return next();
  } catch (err) {
    return res.status(401).json({ error: 'Token inválido o expirado' });
  }
}

/**
 * Middleware que restringe el acceso únicamente a usuarios con rol superadmin.
 */
function requireSuperadmin(req, res, next) {
  if (!req.admin || req.admin.rol !== 'superadmin') {
    return res.status(403).json({ error: 'Acceso denegado: se requiere rol superadmin' });
  }
  return next();
}

module.exports = { verifyJWT, requireSuperadmin };
