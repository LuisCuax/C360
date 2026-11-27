const { Client, Databases, Query, ID } = require('node-appwrite');

const endpoint = process.env.APPWRITE_ENDPOINT || 'https://cloud.appwrite.io/v1';
const projectId = process.env.APPWRITE_PROJECT_ID;
const apiKey = process.env.APPWRITE_API_KEY;
const DATABASE_ID = process.env.APPWRITE_DATABASE_ID || 'community360';

if (!projectId || !apiKey) {
  console.warn('[Appwrite] Advertencia: APPWRITE_PROJECT_ID o APPWRITE_API_KEY no están definidos en .env');
}

const client = new Client()
  .setEndpoint(endpoint)
  .setProject(projectId || '')
  .setKey(apiKey || '');

const databases = new Databases(client);

/**
 * Elimina metadatos internos de Appwrite ($id, $createdAt, etc.) para devolver objetos limpios.
 */
function stripAppwriteMeta(doc) {
  if (!doc) return doc;
  const clean = {};
  for (const [key, value] of Object.entries(doc)) {
    if (!key.startsWith('$')) {
      clean[key] = value;
    }
  }
  return clean;
}

/**
 * Lista todos los documentos de una colección paginando en bloques de 100
 * (evita el límite por defecto de 25 documentos de Appwrite).
 */
async function listAllDocuments(collectionId, baseQueries = [], maxDocs = Infinity) {
  const results = [];
  let offset = 0;
  const pageSize = 100;

  while (results.length < maxDocs) {
    const remaining = maxDocs === Infinity ? pageSize : Math.min(pageSize, maxDocs - results.length);
    const response = await databases.listDocuments(DATABASE_ID, collectionId, [
      ...baseQueries,
      Query.limit(remaining),
      Query.offset(offset),
    ]);

    results.push(...response.documents);
    if (response.documents.length < remaining || results.length >= response.total) {
      break;
    }
    offset += response.documents.length;
  }

  return results;
}

module.exports = {
  client,
  databases,
  DATABASE_ID,
  Query,
  ID,
  stripAppwriteMeta,
  listAllDocuments,
};
