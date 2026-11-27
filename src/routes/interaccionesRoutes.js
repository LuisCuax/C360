const express = require('express');
const crypto = require('crypto');
const { databases, DATABASE_ID, Query, stripAppwriteMeta } = require('../config/appwrite');
const { verifyJWT } = require('../middlewares/authMiddleware');
const { getCacheItem, refreshCache } = require('../services/cacheService');

const router = express.Router();

/**
 * Resuelve los nombres de catálogos y etiquetas para una interacción.
 */
async function enrichInteraction(docData, preloadedTagsMap = null) {
  const id = docData.id_interaccion;
  let etiquetas = [];

  if (preloadedTagsMap) {
    etiquetas = preloadedTagsMap.get(id) || [];
  } else {
    const tagRes = await databases.listDocuments(DATABASE_ID, 'interaccion_etiqueta', [
      Query.equal('id_interaccion', id),
      Query.limit(100),
    ]);

    for (const tDoc of tagRes.documents) {
      const tagObj = getCacheItem('etiquetas', tDoc.id_etiqueta);
      etiquetas.push(tagObj ? tagObj.nombre : String(tDoc.id_etiqueta));
    }
  }

  return {
    ...docData,
    canal: getCacheItem('canales', docData.id_canal)?.nombre || String(docData.id_canal),
    tipo: getCacheItem('tipos_interaccion', docData.id_tipo)?.nombre || String(docData.id_tipo),
    tema: getCacheItem('temas', docData.id_tema)?.nombre || String(docData.id_tema),
    dispositivo: getCacheItem('dispositivos', docData.id_dispositivo)?.nombre || String(docData.id_dispositivo),
    etiquetas,
  };
}

/**
 * Normaliza etiquetas y crea documentos puente en interaccion_etiqueta en Appwrite.
 */
async function syncEtiquetas(idInteraccion, etiquetasInput) {
  if (!Array.isArray(etiquetasInput) || etiquetasInput.length === 0) return false;

  const uniqueNames = [
    ...new Set(
      etiquetasInput
        .map((t) => String(t).trim().toLowerCase())
        .filter(Boolean)
    ),
  ];

  let createdNewTag = false;

  await Promise.all(
    uniqueNames.map(async (tagName) => {
      const existingTagRes = await databases.listDocuments(DATABASE_ID, 'etiquetas', [
        Query.equal('nombre', tagName),
        Query.limit(1),
      ]);

      let id_etiqueta;
      if (existingTagRes.total > 0) {
        const existingDoc = existingTagRes.documents[0];
        id_etiqueta = existingDoc.id_etiqueta || existingDoc.$id;
      } else {
        id_etiqueta = `tag_${crypto.randomUUID().slice(0, 8)}`;
        await databases.createDocument(DATABASE_ID, 'etiquetas', id_etiqueta, {
          id_etiqueta,
          nombre: tagName,
        });
        createdNewTag = true;
      }

      const id_doc = `${idInteraccion}_${id_etiqueta}`;
      // Appwrite document IDs permiten hasta 36 chars (a-z, A-Z, 0-9, ., -, _)
      const safeDocId = id_doc.length <= 36 ? id_doc : crypto.createHash('md5').update(id_doc).digest('hex');

      await databases.createDocument(DATABASE_ID, 'interaccion_etiqueta', safeDocId, {
        id_doc,
        id_interaccion: idInteraccion,
        id_etiqueta,
      });
    })
  );

  return createdNewTag;
}

/**
 * Verifica si un usuario existe en la colección usuarios.
 */
async function userExists(idUsuario) {
  try {
    await databases.getDocument(DATABASE_ID, 'usuarios', String(idUsuario));
    return true;
  } catch (err) {
    if (err.code === 404) {
      // Fallback por si el $id no coincide con el campo id_usuario
      const res = await databases.listDocuments(DATABASE_ID, 'usuarios', [
        Query.equal('id_usuario', String(idUsuario)),
        Query.limit(1),
      ]);
      return res.total > 0;
    }
    throw err;
  }
}

/**
 * GET /api/interacciones
 * Lista filtrable por id_canal, id_tema, id_tipo, id_usuario, ordenada por timestamp_utc DESC.
 */
router.get('/', verifyJWT, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const offset = (page - 1) * limit;
    const idCanal = req.query.id_canal ? Number(req.query.id_canal) : null;
    const idTema = req.query.id_tema ? Number(req.query.id_tema) : null;
    const idTipo = req.query.id_tipo ? Number(req.query.id_tipo) : null;
    const idUsuario = req.query.id_usuario ? String(req.query.id_usuario).trim() : '';

    const queries = [Query.orderDesc('timestamp_utc'), Query.limit(limit), Query.offset(offset)];

    if (idCanal !== null && !Number.isNaN(idCanal)) {
      queries.push(Query.equal('id_canal', idCanal));
    }
    if (idTema !== null && !Number.isNaN(idTema)) {
      queries.push(Query.equal('id_tema', idTema));
    }
    if (idTipo !== null && !Number.isNaN(idTipo)) {
      queries.push(Query.equal('id_tipo', idTipo));
    }
    if (idUsuario) {
      queries.push(Query.equal('id_usuario', idUsuario));
    }

    const result = await databases.listDocuments(DATABASE_ID, 'interacciones', queries);

    const rawItems = [];
    const ids = [];
    for (const doc of result.documents) {
      const clean = stripAppwriteMeta(doc);
      const id = clean.id_interaccion || doc.$id;
      rawItems.push({ ...clean, id_interaccion: id });
      ids.push(id);
    }

    // Cargar etiquetas puente en lotes de 30
    const tagsMap = new Map();
    for (let i = 0; i < ids.length; i += 30) {
      const chunk = ids.slice(i, i + 30);
      const bridgeRes = await databases.listDocuments(DATABASE_ID, 'interaccion_etiqueta', [
        Query.equal('id_interaccion', chunk),
        Query.limit(100),
      ]);

      for (const bDoc of bridgeRes.documents) {
        const tagObj = getCacheItem('etiquetas', bDoc.id_etiqueta);
        const tagName = tagObj ? tagObj.nombre : String(bDoc.id_etiqueta);
        if (!tagsMap.has(bDoc.id_interaccion)) tagsMap.set(bDoc.id_interaccion, []);
        tagsMap.get(bDoc.id_interaccion).push(tagName);
      }
    }

    const items = await Promise.all(rawItems.map((item) => enrichInteraction(item, tagsMap)));
    const total = result.total;
    const totalPages = Math.max(1, Math.ceil(total / limit));

    return res.json({ page, limit, total, totalPages, items });
  } catch (err) {
    console.error('[Interacciones] Error listando:', err);
    return res.status(500).json({ error: 'Error al consultar interacciones' });
  }
});

/**
 * POST /api/interacciones
 * Crea una nueva interacción validando integridad referencial y emite interaccion:creada.
 */
router.post('/', verifyJWT, async (req, res) => {
  try {
    const {
      id_usuario,
      id_canal,
      id_tipo,
      id_tema,
      id_dispositivo,
      texto = null,
      sentimiento = 0,
      reacciones_recibidas = 0,
      etiquetas = [],
      timestamp_utc,
    } = req.body || {};

    if (!id_usuario) {
      return res.status(400).json({ error: 'El campo id_usuario es obligatorio' });
    }

    const exists = await userExists(id_usuario);
    if (!exists) {
      return res.status(400).json({ error: `El usuario '${id_usuario}' no existe en Appwrite` });
    }

    const numCanal = Number(id_canal);
    const numTipo = Number(id_tipo);
    const numTema = Number(id_tema);
    const numDisp = Number(id_dispositivo);

    if (!getCacheItem('canales', numCanal)) {
      return res.status(400).json({ error: `id_canal inválido: ${id_canal}` });
    }
    if (!getCacheItem('tipos_interaccion', numTipo)) {
      return res.status(400).json({ error: `id_tipo inválido: ${id_tipo}` });
    }
    if (!getCacheItem('temas', numTema)) {
      return res.status(400).json({ error: `id_tema inválido: ${id_tema}` });
    }
    if (!getCacheItem('dispositivos', numDisp)) {
      return res.status(400).json({ error: `id_dispositivo inválido: ${id_dispositivo}` });
    }

    const nowIso = new Date().toISOString();
    const id_interaccion = crypto.randomUUID();
    const docData = {
      id_interaccion,
      id_usuario: String(id_usuario),
      id_canal: numCanal,
      id_tipo: numTipo,
      id_tema: numTema,
      id_dispositivo: numDisp,
      timestamp_utc: timestamp_utc || nowIso,
      texto: texto !== null && texto !== undefined ? String(texto) : null,
      sentimiento: Math.max(-1, Math.min(1, Number(sentimiento) || 0)),
      reacciones_recibidas: Math.max(0, Number(reacciones_recibidas) || 0),
      origen_carga: 'api',
      creado_en: nowIso,
      actualizado_en: nowIso,
    };

    await databases.createDocument(DATABASE_ID, 'interacciones', id_interaccion, docData);

    const createdNewTag = await syncEtiquetas(id_interaccion, etiquetas);
    if (createdNewTag) {
      await refreshCache('etiquetas');
    }

    const enriched = await enrichInteraction(docData);
    if (req.io) {
      req.io.emit('interaccion:creada', enriched);
    }

    return res.status(201).json(enriched);
  } catch (err) {
    console.error('[Interacciones] Error creando:', err);
    return res.status(500).json({ error: 'Error al crear la interacción' });
  }
});

/**
 * PUT /api/interacciones/:id
 * Actualiza una interacción existente y sus etiquetas; emite interaccion:actualizada.
 */
router.put('/:id', verifyJWT, async (req, res) => {
  try {
    const id = req.params.id;
    let existing;
    try {
      existing = await databases.getDocument(DATABASE_ID, 'interacciones', id);
    } catch (err) {
      if (err.code === 404) {
        return res.status(404).json({ error: 'Interacción no encontrada' });
      }
      throw err;
    }

    const body = req.body || {};
    const updates = {
      actualizado_en: new Date().toISOString(),
    };

    if (body.texto !== undefined) {
      updates.texto = body.texto !== null ? String(body.texto) : null;
    }
    if (body.sentimiento !== undefined) {
      updates.sentimiento = Math.max(-1, Math.min(1, Number(body.sentimiento) || 0));
    }
    if (body.reacciones_recibidas !== undefined) {
      updates.reacciones_recibidas = Math.max(0, Number(body.reacciones_recibidas) || 0);
    }
    if (body.id_tema !== undefined) {
      const numTema = Number(body.id_tema);
      if (!getCacheItem('temas', numTema)) {
        return res.status(400).json({ error: `id_tema inválido: ${body.id_tema}` });
      }
      updates.id_tema = numTema;
    }
    if (body.id_canal !== undefined) {
      const numCanal = Number(body.id_canal);
      if (!getCacheItem('canales', numCanal)) {
        return res.status(400).json({ error: `id_canal inválido: ${body.id_canal}` });
      }
      updates.id_canal = numCanal;
    }
    if (body.id_tipo !== undefined) {
      const numTipo = Number(body.id_tipo);
      if (!getCacheItem('tipos_interaccion', numTipo)) {
        return res.status(400).json({ error: `id_tipo inválido: ${body.id_tipo}` });
      }
      updates.id_tipo = numTipo;
    }
    if (body.id_dispositivo !== undefined) {
      const numDisp = Number(body.id_dispositivo);
      if (!getCacheItem('dispositivos', numDisp)) {
        return res.status(400).json({ error: `id_dispositivo inválido: ${body.id_dispositivo}` });
      }
      updates.id_dispositivo = numDisp;
    }

    await databases.updateDocument(DATABASE_ID, 'interacciones', id, updates);

    if (Array.isArray(body.etiquetas)) {
      const oldBridge = await databases.listDocuments(DATABASE_ID, 'interaccion_etiqueta', [
        Query.equal('id_interaccion', id),
        Query.limit(100),
      ]);

      await Promise.all(
        oldBridge.documents.map((bDoc) =>
          databases.deleteDocument(DATABASE_ID, 'interaccion_etiqueta', bDoc.$id)
        )
      );

      const createdNewTag = await syncEtiquetas(id, body.etiquetas);
      if (createdNewTag) {
        await refreshCache('etiquetas');
      }
    }

    const merged = { ...stripAppwriteMeta(existing), ...updates, id_interaccion: id };
    const enriched = await enrichInteraction(merged);

    if (req.io) {
      req.io.emit('interaccion:actualizada', enriched);
    }

    return res.json(enriched);
  } catch (err) {
    console.error('[Interacciones] Error actualizando:', err);
    return res.status(500).json({ error: 'Error al actualizar la interacción' });
  }
});

/**
 * DELETE /api/interacciones/:id
 * Elimina la interacción y sus relaciones en interaccion_etiqueta; emite interaccion:eliminada.
 */
router.delete('/:id', verifyJWT, async (req, res) => {
  try {
    const id = req.params.id;
    try {
      await databases.getDocument(DATABASE_ID, 'interacciones', id);
    } catch (err) {
      if (err.code === 404) {
        return res.status(404).json({ error: 'Interacción no encontrada' });
      }
      throw err;
    }

    const bridgeRes = await databases.listDocuments(DATABASE_ID, 'interaccion_etiqueta', [
      Query.equal('id_interaccion', id),
      Query.limit(100),
    ]);

    await Promise.all([
      databases.deleteDocument(DATABASE_ID, 'interacciones', id),
      ...bridgeRes.documents.map((bDoc) =>
        databases.deleteDocument(DATABASE_ID, 'interaccion_etiqueta', bDoc.$id)
      ),
    ]);

    if (req.io) {
      req.io.emit('interaccion:eliminada', { id });
    }

    return res.json({ message: 'Interacción eliminada correctamente', id });
  } catch (err) {
    console.error('[Interacciones] Error eliminando:', err);
    return res.status(500).json({ error: 'Error al eliminar la interacción' });
  }
});

module.exports = router;
