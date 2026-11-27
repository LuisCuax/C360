require('dotenv').config();
const { databases, DATABASE_ID } = require('../config/appwrite');

const SCHEMA = [
  {
    id: 'ubicaciones',
    attributes: [
      { type: 'string', key: 'id_ubicacion', size: 64, required: true },
      { type: 'string', key: 'pais', size: 100, required: true },
      { type: 'string', key: 'estado', size: 100, required: false },
      { type: 'string', key: 'ciudad', size: 100, required: false },
      { type: 'string', key: 'zona_horaria', size: 64, required: false },
    ],
  },
  {
    id: 'canales',
    attributes: [
      { type: 'integer', key: 'id_canal', required: true },
      { type: 'string', key: 'nombre', size: 100, required: true },
    ],
  },
  {
    id: 'tipos_interaccion',
    attributes: [
      { type: 'integer', key: 'id_tipo', required: true },
      { type: 'string', key: 'nombre', size: 100, required: true },
    ],
  },
  {
    id: 'temas',
    attributes: [
      { type: 'integer', key: 'id_tema', required: true },
      { type: 'string', key: 'nombre', size: 100, required: true },
    ],
  },
  {
    id: 'dispositivos',
    attributes: [
      { type: 'integer', key: 'id_dispositivo', required: true },
      { type: 'string', key: 'nombre', size: 100, required: true },
    ],
  },
  {
    id: 'etiquetas',
    attributes: [
      { type: 'string', key: 'id_etiqueta', size: 64, required: true },
      { type: 'string', key: 'nombre', size: 100, required: true },
    ],
    indexes: [{ key: 'idx_etiquetas_nombre', type: 'key', attributes: ['nombre'] }],
  },
  {
    id: 'usuarios',
    attributes: [
      { type: 'string', key: 'id_usuario', size: 64, required: true },
      { type: 'string', key: 'alias', size: 100, required: true },
      { type: 'string', key: 'fecha_ingreso', size: 64, required: false },
      { type: 'string', key: 'id_ubicacion', size: 64, required: false },
      { type: 'float', key: 'latitud', required: false },
      { type: 'float', key: 'longitud', required: false },
      { type: 'string', key: 'rango_edad', size: 32, required: false },
      { type: 'string', key: 'especie_fursona', size: 100, required: false },
      { type: 'string', key: 'interes_principal', size: 100, required: false },
      { type: 'integer', key: 'id_canal_principal', required: false },
      { type: 'boolean', key: 'es_artista', required: false },
      { type: 'integer', key: 'mensajes_30d', required: false },
      { type: 'integer', key: 'reacciones_30d', required: false },
      { type: 'integer', key: 'eventos_asistidos', required: false },
      { type: 'integer', key: 'comisiones_compradas', required: false },
      { type: 'float', key: 'sentimiento_promedio', required: false },
      { type: 'string', key: 'ultima_actividad', size: 64, required: false },
      { type: 'string', key: 'estatus', size: 32, required: true },
      { type: 'boolean', key: 'consentimiento_datos', required: true },
      { type: 'boolean', key: 'es_outlier_actividad', required: false },
    ],
    indexes: [{ key: 'idx_usuarios_id', type: 'key', attributes: ['id_usuario'] }],
  },
  {
    id: 'interacciones',
    attributes: [
      { type: 'string', key: 'id_interaccion', size: 64, required: true },
      { type: 'string', key: 'id_usuario', size: 64, required: true },
      { type: 'integer', key: 'id_canal', required: true },
      { type: 'integer', key: 'id_tipo', required: true },
      { type: 'integer', key: 'id_tema', required: true },
      { type: 'integer', key: 'id_dispositivo', required: true },
      { type: 'string', key: 'timestamp_utc', size: 64, required: true },
      { type: 'string', key: 'texto', size: 2000, required: false },
      { type: 'float', key: 'sentimiento', required: false },
      { type: 'integer', key: 'reacciones_recibidas', required: false },
      { type: 'string', key: 'origen_carga', size: 16, required: true },
      { type: 'string', key: 'creado_en', size: 64, required: true },
      { type: 'string', key: 'actualizado_en', size: 64, required: true },
    ],
    indexes: [
      { key: 'idx_inter_timestamp', type: 'key', attributes: ['timestamp_utc'], orders: ['DESC'] },
      { key: 'idx_inter_canal', type: 'key', attributes: ['id_canal'] },
      { key: 'idx_inter_tema', type: 'key', attributes: ['id_tema'] },
      { key: 'idx_inter_tipo', type: 'key', attributes: ['id_tipo'] },
      { key: 'idx_inter_usuario', type: 'key', attributes: ['id_usuario'] },
    ],
  },
  {
    id: 'interaccion_etiqueta',
    attributes: [
      { type: 'string', key: 'id_doc', size: 128, required: true },
      { type: 'string', key: 'id_interaccion', size: 64, required: true },
      { type: 'string', key: 'id_etiqueta', size: 64, required: true },
    ],
    indexes: [
      { key: 'idx_ie_interaccion', type: 'key', attributes: ['id_interaccion'] },
    ],
  },
  {
    id: 'admin_usuarios',
    attributes: [
      { type: 'string', key: 'id_admin', size: 64, required: true },
      { type: 'string', key: 'correo', size: 150, required: true },
      { type: 'string', key: 'nombre', size: 120, required: true },
      { type: 'string', key: 'password_hash', size: 255, required: true },
      { type: 'string', key: 'rol', size: 32, required: true },
      { type: 'boolean', key: 'activo', required: true },
      { type: 'string', key: 'creado_en', size: 64, required: true },
    ],
    indexes: [{ key: 'idx_admin_correo', type: 'unique', attributes: ['correo'] }],
  },
];

async function createAttribute(colId, attr) {
  try {
    if (attr.type === 'string') {
      await databases.createStringAttribute(DATABASE_ID, colId, attr.key, attr.size, attr.required);
    } else if (attr.type === 'integer') {
      await databases.createIntegerAttribute(DATABASE_ID, colId, attr.key, attr.required);
    } else if (attr.type === 'float') {
      await databases.createFloatAttribute(DATABASE_ID, colId, attr.key, attr.required);
    } else if (attr.type === 'boolean') {
      await databases.createBooleanAttribute(DATABASE_ID, colId, attr.key, attr.required);
    }
  } catch (err) {
    if (err.code !== 409) throw err;
  }
}

async function main() {
  const checkOnly = process.argv.includes('--check');

  try {
    await databases.get(DATABASE_ID);
    console.log(`[Setup] Base de datos '${DATABASE_ID}' encontrada.`);
  } catch (err) {
    if (err.code === 404 && !checkOnly) {
      await databases.create(DATABASE_ID, DATABASE_ID);
      console.log(`[Setup] Base de datos '${DATABASE_ID}' creada.`);
    } else {
      throw err;
    }
  }

  const existing = await databases.listCollections(DATABASE_ID);
  console.log(`[Setup] Colecciones actuales en '${DATABASE_ID}' (${existing.total}):`);
  for (const col of existing.collections) {
    console.log(`  - name: "${col.name}" | $id: "${col.$id}"`);
  }

  if (checkOnly) {
    process.exit(0);
  }

  for (const colDef of SCHEMA) {
    const found = existing.collections.find((c) => c.$id === colDef.id);
    if (!found) {
      await databases.createCollection(DATABASE_ID, colDef.id, colDef.id);
      console.log(`[Setup] Colección '${colDef.id}' creada.`);
    } else {
      console.log(`[Setup] Colección '${colDef.id}' ya existe.`);
    }

    for (const attr of colDef.attributes) {
      await createAttribute(colDef.id, attr);
    }

    if (colDef.indexes) {
      // Esperar brevemente a que Appwrite registre los atributos antes de crear índices
      await new Promise((r) => setTimeout(r, 1500));
      for (const idx of colDef.indexes) {
        try {
          await databases.createIndex(
            DATABASE_ID,
            colDef.id,
            idx.key,
            idx.type,
            idx.attributes,
            idx.orders
          );
        } catch (err) {
          if (err.code !== 409) {
            console.warn(`[Setup] Aviso índice ${idx.key} en ${colDef.id}: ${err.message}`);
          }
        }
      }
    }
  }

  console.log('[Setup] Esquema 3FN verificado/creado correctamente en Appwrite.');
  process.exit(0);
}

main().catch((err) => {
  console.error('[Setup] Error:', err.message || err);
  process.exit(1);
});
