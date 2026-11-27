const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { databases, DATABASE_ID, Query, listAllDocuments } = require('../config/appwrite');
const { verifyJWT, requireSuperadmin } = require('../middlewares/authMiddleware');

const router = express.Router();

// Todas las rutas de administración requieren JWT válido y rol superadmin
router.use(verifyJWT, requireSuperadmin);

/**
 * GET /api/admin/usuarios
 * Lista los administradores/evaluadores registrados (sin exponer password_hash).
 */
router.get('/usuarios', async (_req, res) => {
  try {
    const docs = await listAllDocuments('admin_usuarios');
    const items = docs
      .map((d) => ({
        id_admin: d.id_admin || d.$id,
        nombre: d.nombre,
        correo: d.correo,
        rol: d.rol || 'admin',
        activo: d.activo !== false,
        creado_en: d.creado_en,
      }))
      .sort((a, b) => new Date(b.creado_en || 0) - new Date(a.creado_en || 0));

    return res.json({ total: items.length, items });
  } catch (err) {
    console.error('[Admin] Error listando administradores:', err);
    return res.status(500).json({ error: 'Error al listar administradores' });
  }
});

/**
 * POST /api/admin/usuarios
 * Crea un nuevo usuario administrador o evaluador (ej. docente evaluador).
 */
router.post('/usuarios', async (req, res) => {
  try {
    const correo = String(req.body?.correo || '').trim().toLowerCase();
    const nombre = String(req.body?.nombre || '').trim();
    const password = String(req.body?.password || '');
    const rol = String(req.body?.rol || 'evaluador').trim();

    if (!correo || !nombre || !password) {
      return res.status(400).json({ error: 'Nombre, correo y contraseña son obligatorios' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres' });
    }

    const allowedRoles = ['superadmin', 'admin', 'evaluador'];
    if (!allowedRoles.includes(rol)) {
      return res.status(400).json({ error: `Rol inválido. Valores permitidos: ${allowedRoles.join(', ')}` });
    }

    const existing = await databases.listDocuments(DATABASE_ID, 'admin_usuarios', [
      Query.equal('correo', correo),
      Query.limit(1),
    ]);

    if (existing.total > 0) {
      return res.status(409).json({ error: `Ya existe una cuenta registrada con el correo ${correo}` });
    }

    const id_admin = crypto.randomUUID();
    const password_hash = await bcrypt.hash(password, 12);
    const creado_en = new Date().toISOString();

    await databases.createDocument(DATABASE_ID, 'admin_usuarios', id_admin, {
      id_admin,
      correo,
      nombre,
      password_hash,
      rol,
      activo: true,
      creado_en,
    });

    return res.status(201).json({
      message: 'Usuario administrativo creado correctamente',
      admin: { id_admin, correo, nombre, rol, activo: true, creado_en },
    });
  } catch (err) {
    console.error('[Admin] Error creando administrador:', err);
    return res.status(500).json({ error: 'Error interno al crear usuario administrativo' });
  }
});

/**
 * PATCH /api/admin/usuarios/:id/estado
 * Activa o desactiva una cuenta administrativa.
 */
router.patch('/usuarios/:id/estado', async (req, res) => {
  try {
    const id = req.params.id;
    if (req.admin.id_admin === id) {
      return res.status(400).json({ error: 'No puedes desactivar tu propia cuenta' });
    }

    let doc;
    try {
      doc = await databases.getDocument(DATABASE_ID, 'admin_usuarios', id);
    } catch (err) {
      if (err.code === 404) {
        return res.status(404).json({ error: 'Usuario administrativo no encontrado' });
      }
      throw err;
    }

    const nuevoEstado = req.body?.activo !== undefined ? Boolean(req.body.activo) : !(doc.activo !== false);
    await databases.updateDocument(DATABASE_ID, 'admin_usuarios', id, { activo: nuevoEstado });

    return res.json({ id_admin: id, activo: nuevoEstado });
  } catch (err) {
    console.error('[Admin] Error actualizando estado:', err);
    return res.status(500).json({ error: 'Error al actualizar estado de administrador' });
  }
});

module.exports = router;

