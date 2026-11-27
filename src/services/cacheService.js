const { listAllDocuments, stripAppwriteMeta } = require('../config/appwrite');

const CATALOG_COLLECTIONS = [
  'ubicaciones',
  'canales',
  'tipos_interaccion',
  'temas',
  'dispositivos',
  'etiquetas',
];

// Almacenamiento en RAM: cada colección tiene un Map (soporta claves number y string) y un array ordenado
const caches = {
  ubicaciones: { map: new Map(), list: [] },
  canales: { map: new Map(), list: [] },
  tipos_interaccion: { map: new Map(), list: [] },
  temas: { map: new Map(), list: [] },
  dispositivos: { map: new Map(), list: [] },
  etiquetas: { map: new Map(), list: [] },
};

const ID_FIELD_MAP = {
  ubicaciones: 'id_ubicacion',
  canales: 'id_canal',
  tipos_interaccion: 'id_tipo',
  temas: 'id_tema',
  dispositivos: 'id_dispositivo',
  etiquetas: 'id_etiqueta',
};

/**
 * Carga una colección de catálogo específica desde Appwrite hacia RAM.
 */
async function refreshCache(collectionName) {
  if (!CATALOG_COLLECTIONS.includes(collectionName)) {
    throw new Error(`Colección de catálogo no válida: ${collectionName}`);
  }

  const docs = await listAllDocuments(collectionName);
  const map = new Map();
  const list = [];
  const idField = ID_FIELD_MAP[collectionName];

  for (const doc of docs) {
    const data = stripAppwriteMeta(doc);
    const rawId = data[idField] !== undefined ? data[idField] : doc.$id;
    const item = { ...data, [idField]: rawId };

    // Guardar por clave exacta, string y número (si aplica) para búsquedas flexibles
    map.set(rawId, item);
    map.set(String(rawId), item);
    if (!Number.isNaN(Number(rawId)) && typeof rawId !== 'boolean') {
      map.set(Number(rawId), item);
    }

    list.push(item);
  }

  // Ordenar catálogos numéricos o alfabéticos
  list.sort((a, b) => {
    const idA = a[idField];
    const idB = b[idField];
    if (typeof idA === 'number' && typeof idB === 'number') {
      return idA - idB;
    }
    return String(idA).localeCompare(String(idB));
  });

  caches[collectionName] = { map, list };
  return list.length;
}

/**
 * Carga los 6 catálogos en paralelo al iniciar el servidor.
 */
async function loadAllCaches() {
  const counts = {};
  await Promise.all(
    CATALOG_COLLECTIONS.map(async (col) => {
      counts[col] = await refreshCache(col);
    })
  );
  console.log('[Cache] Catálogos cargados en RAM desde Appwrite:', counts);
  return counts;
}

/**
 * Obtiene un registro de catálogo desde RAM por su ID (number o string).
 */
function getCacheItem(collectionName, id) {
  if (id === null || id === undefined) return null;
  const col = caches[collectionName];
  if (!col) return null;
  return col.map.get(id) || col.map.get(String(id)) || null;
}

/**
 * Devuelve la lista completa de una colección en caché.
 */
function getCacheList(collectionName) {
  const col = caches[collectionName];
  return col ? col.list : [];
}

/**
 * Devuelve todos los catálogos en formato serializable para el frontend.
 */
function getAllCatalogs() {
  return {
    ubicaciones: caches.ubicaciones.list,
    canales: caches.canales.list,
    tipos_interaccion: caches.tipos_interaccion.list,
    temas: caches.temas.list,
    dispositivos: caches.dispositivos.list,
    etiquetas: caches.etiquetas.list,
  };
}

module.exports = {
  CATALOG_COLLECTIONS,
  caches,
  loadAllCaches,
  refreshCache,
  getCacheItem,
  getCacheList,
  getAllCatalogs,
};
