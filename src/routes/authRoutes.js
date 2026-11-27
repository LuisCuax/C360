const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { databases, DATABASE_ID, Query } = require('../config/appwrite');

const router = express.Router();

/**
 * POST /api/auth/login
 * Valida correo y password contra admin_usuarios en Appwrite y devuelve un JWT.
 */
router.post('/login', async (req, res) => {
  try {
    const correo = String(req.body?.correo || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!correo || !password) {
      return res.status(400).json({ error: 'Correo y contraseña requeridos' });
    }

    const result = await databases.listDocuments(DATABASE_ID, 'admin_usuarios', [
      Query.equal('correo', correo),
      Query.limit(1),
    ]);

    if (result.total === 0) {
      return res.status(401).json({ error: 'Credenciales inválidas' });
    }

    const adminDoc = result.documents[0];
    if (adminDoc.activo === false) {
      return res.status(403).json({ error: 'Cuenta de administrador desactivada' });
    }

    const validPassword = await bcrypt.compare(password, adminDoc.password_hash || '');
    if (!validPassword) {
      return res.status(401).json({ error: 'Credenciales inválidas' });
    }

    const secret = process.env.JWT_SECRET;
    if (!secret) {
      return res.status(500).json({ error: 'JWT_SECRET no configurado en el servidor' });
    }

    const payload = {
      id_admin: adminDoc.id_admin || adminDoc.$id,
      correo: adminDoc.correo,
      rol: adminDoc.rol || 'admin',
    };

    const token = jwt.sign(payload, secret, {
      expiresIn: process.env.JWT_EXPIRES_IN || '8h',
    });

    return res.json({
      token,
      admin: {
        id_admin: adminDoc.id_admin || adminDoc.$id,
        nombre: adminDoc.nombre,
        correo: adminDoc.correo,
        rol: adminDoc.rol,
      },
    });
  } catch (err) {
    console.error('[Auth] Error en login:', err);
    return res.status(500).json({ error: 'Error interno al autenticar' });
  }
});

/**
 * POST /api/auth/seed-admin
 * Crea el primer administrador protegido por header x-seed-key.
 */
router.post('/seed-admin', async (req, res) => {
  try {
    const seedKey = req.headers['x-seed-key'];
    const expectedKey = process.env.ADMIN_SEED_KEY;

    if (!expectedKey || seedKey !== expectedKey) {
      return res.status(403).json({ error: 'Clave de seed inválida o no autorizada' });
    }

    const correo = String(req.body?.correo || '').trim().toLowerCase();
    const nombre = String(req.body?.nombre || 'Administrador').trim();
    const password = String(req.body?.password || '');
    const rol = String(req.body?.rol || 'superadmin').trim();

    if (!correo || !password) {
      return res.status(400).json({ error: 'Correo y contraseña requeridos' });
    }

    const existing = await databases.listDocuments(DATABASE_ID, 'admin_usuarios', [
      Query.equal('correo', correo),
      Query.limit(1),
    ]);

    if (existing.total > 0) {
      return res.status(409).json({ error: `Ya existe un administrador con el correo ${correo}` });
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
      message: 'Administrador creado correctamente',
      admin: { id_admin, correo, nombre, rol, activo: true, creado_en },
    });
  } catch (err) {
    console.error('[Auth] Error en seed-admin:', err);
    return res.status(500).json({ error: 'Error interno al crear administrador' });
  }
});

module.exports = router;
