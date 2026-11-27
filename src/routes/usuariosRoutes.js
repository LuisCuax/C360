const express = require('express');
const { listAllDocuments, stripAppwriteMeta } = require('../config/appwrite');
const { verifyJWT } = require('../middlewares/authMiddleware');
const { getCacheItem } = require('../services/cacheService');

const router = express.Router();

/**
 * GET /api/usuarios
 * Lista paginada/filtrable de usuarios con protección estricta de privacidad geográfica.
 */
router.get('/', verifyJWT, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const estatusFilter = req.query.estatus ? String(req.query.estatus).trim() : '';
    const consentFilter = req.query.consentimiento_datos;
    const search = (req.query.alias || req.query.q || '').trim().toLowerCase();

    const docs = await listAllDocuments('usuarios');
    const usuarios = [];

    for (const rawDoc of docs) {
      const u = stripAppwriteMeta(rawDoc);
      const idUsuario = u.id_usuario || rawDoc.$id;
      const hasConsent = u.consentimiento_datos === true;

      if (estatusFilter && u.estatus !== estatusFilter) continue;
      if (consentFilter === 'true' && !hasConsent) continue;
      if (consentFilter === 'false' && hasConsent) continue;

      if (search) {
        const aliasMatch = String(u.alias || '').toLowerCase().includes(search);
        const idMatch = String(idUsuario).toLowerCase().includes(search);
        if (!aliasMatch && !idMatch) continue;
      }

      const canalObj = getCacheItem('canales', u.id_canal_principal);
      const canal_principal = canalObj ? canalObj.nombre : String(u.id_canal_principal || 'N/A');

      // Regla de privacidad geográfica
      let id_ubicacion = null;
      let latitud = null;
      let longitud = null;
      let ubicacion = 'Privado / Sin consentimiento';

      if (hasConsent) {
        id_ubicacion = u.id_ubicacion || null;
        latitud = u.latitud ?? null;
        longitud = u.longitud ?? null;
        if (id_ubicacion) {
          const ubiObj = getCacheItem('ubicaciones', id_ubicacion);
          ubicacion = ubiObj
            ? [ubiObj.ciudad, ubiObj.estado, ubiObj.pais].filter(Boolean).join(', ')
            : id_ubicacion;
        } else {
          ubicacion = 'No especificada';
        }
      }

      usuarios.push({
        ...u,
        id_usuario: idUsuario,
        id_ubicacion,
        latitud,
        longitud,
        ubicacion,
        canal_principal,
      });
    }

    // Ordenar por ultima_actividad descendente
    usuarios.sort((a, b) => {
      const dateA = a.ultima_actividad ? new Date(a.ultima_actividad).getTime() : 0;
      const dateB = b.ultima_actividad ? new Date(b.ultima_actividad).getTime() : 0;
      return dateB - dateA;
    });

    const total = usuarios.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const offset = (page - 1) * limit;
    const items = usuarios.slice(offset, offset + limit);

    return res.json({
      page,
      limit,
      total,
      totalPages,
      items,
    });
  } catch (err) {
    console.error('[Usuarios] Error listando usuarios:', err);
    return res.status(500).json({ error: 'Error al obtener padrón de usuarios' });
  }
});

module.exports = router;
