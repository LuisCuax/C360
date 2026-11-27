require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { databases, DATABASE_ID } = require('../config/appwrite');

const OUTPUT_DIR = path.resolve(process.cwd(), 'output_depurado');

/**
 * Parsea una línea CSV respetando comillas dobles y comas internas.
 */
function parseCsvLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current);
  return result;
}

function readCsv(fileName) {
  const filePath = path.join(OUTPUT_DIR, fileName);
  if (!fs.existsSync(filePath)) {
    throw new Error(`No se encontró el archivo: ${filePath}`);
  }
  const content = fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = content.split('\n').filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const headers = parseCsvLine(lines[0]).map((h) => h.trim());
  const rows = [];

  for (let i = 1; i < lines.length; i += 1) {
    const values = parseCsvLine(lines[i]);
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = values[idx] !== undefined ? values[idx].trim() : '';
    });
    rows.push(obj);
  }
  return rows;
}

function toIntOrNull(val) {
  if (val === '' || val === null || val === undefined) return null;
  const n = parseInt(val, 10);
  return Number.isNaN(n) ? null : n;
}

function toFloatOrNull(val) {
  if (val === '' || val === null || val === undefined) return null;
  const n = parseFloat(val);
  return Number.isNaN(n) ? null : n;
}

function toBool(val) {
  return String(val).toLowerCase() === 'true' || val === '1';
}

function toStrOrNull(val) {
  return val === '' || val === undefined ? null : val;
}

async function uploadCollection(collectionId, items, getDocId, concurrency = 10, upsert = false) {
  let created = 0;
  let updated = 0;
  let skipped = 0;
  let errors = 0;

  for (let i = 0; i < items.length; i += concurrency) {
    const chunk = items.slice(i, i + concurrency);
    await Promise.all(
      chunk.map(async (item) => {
        const docId = String(getDocId(item));
        try {
          await databases.createDocument(DATABASE_ID, collectionId, docId, item);
          created += 1;
        } catch (err) {
          if (err.code === 409) {
            if (upsert) {
              try {
                await databases.updateDocument(DATABASE_ID, collectionId, docId, item);
                updated += 1;
              } catch (updErr) {
                errors += 1;
                if (errors <= 3) {
                  console.error(`[Import] Error actualizando ${collectionId}/${docId}:`, updErr.message);
                }
              }
            } else {
              skipped += 1;
            }
          } else {
            errors += 1;
            if (errors <= 3) {
              console.error(`[Import] Error en ${collectionId}/${docId}:`, err.message);
            }
          }
        }
      })
    );
  }

  console.log(`[Import] ${collectionId}: ${created} creados, ${updated} actualizados, ${skipped} omitidos, ${errors} errores (total CSV: ${items.length})`);
}

async function main() {
  const upsert = process.argv.includes('--upsert');
  console.log(`[Import] Iniciando carga desde output_depurado/ hacia Appwrite (upsert=${upsert})...`);

  // 1. Catálogos
  const canales = readCsv('catalogo_canales.csv').map((r) => ({
    id_canal: toIntOrNull(r.id_canal),
    nombre: r.nombre,
  }));
  await uploadCollection('canales', canales, (r) => r.id_canal, 10, upsert);

  const dispositivos = readCsv('catalogo_dispositivos.csv').map((r) => ({
    id_dispositivo: toIntOrNull(r.id_dispositivo),
    nombre: r.nombre,
  }));
  await uploadCollection('dispositivos', dispositivos, (r) => r.id_dispositivo, 10, upsert);

  const etiquetas = readCsv('catalogo_etiquetas.csv').map((r) => ({
    id_etiqueta: r.id_etiqueta,
    nombre: r.nombre,
  }));
  await uploadCollection('etiquetas', etiquetas, (r) => r.id_etiqueta, 10, upsert);

  const temas = readCsv('catalogo_temas.csv').map((r) => ({
    id_tema: toIntOrNull(r.id_tema),
    nombre: r.nombre,
  }));
  await uploadCollection('temas', temas, (r) => r.id_tema, 10, upsert);

  const tipos = readCsv('catalogo_tipos.csv').map((r) => ({
    id_tipo: toIntOrNull(r.id_tipo),
    nombre: r.nombre,
  }));
  await uploadCollection('tipos_interaccion', tipos, (r) => r.id_tipo, 10, upsert);

  const ubicaciones = readCsv('catalogo_ubicaciones.csv').map((r) => ({
    id_ubicacion: r.id_ubicacion,
    pais: r.pais,
    estado: toStrOrNull(r.estado),
    ciudad: toStrOrNull(r.ciudad),
    zona_horaria: toStrOrNull(r.zona_horaria),
  }));
  await uploadCollection('ubicaciones', ubicaciones, (r) => r.id_ubicacion, 10, upsert);

  // 2. Usuarios
  const usuarios = readCsv('usuarios_depurados.csv').map((r) => {
    const consent = toBool(r.consentimiento_datos);
    return {
      id_usuario: r.id_usuario,
      alias: r.alias,
      fecha_ingreso: toStrOrNull(r.fecha_ingreso),
      id_ubicacion: consent ? toStrOrNull(r.id_ubicacion) : null,
      latitud: consent ? toFloatOrNull(r.latitud) : null,
      longitud: consent ? toFloatOrNull(r.longitud) : null,
      rango_edad: toStrOrNull(r.rango_edad),
      especie_fursona: toStrOrNull(r.especie_fursona),
      interes_principal: toStrOrNull(r.interes_principal),
      id_canal_principal: toIntOrNull(r.id_canal_principal),
      es_artista: toBool(r.es_artista),
      mensajes_30d: toIntOrNull(r.mensajes_30d) ?? 0,
      reacciones_30d: toIntOrNull(r.reacciones_30d) ?? 0,
      eventos_asistidos: toIntOrNull(r.eventos_asistidos) ?? 0,
      comisiones_compradas: toIntOrNull(r.comisiones_compradas) ?? 0,
      sentimiento_promedio: toFloatOrNull(r.sentimiento_promedio) ?? 0,
      ultima_actividad: toStrOrNull(r.ultima_actividad),
      estatus: r.estatus || 'activo',
      consentimiento_datos: consent,
      es_outlier_actividad: toBool(r.es_outlier_actividad),
    };
  });
  await uploadCollection('usuarios', usuarios, (r) => r.id_usuario, 10, upsert);

  // 3. Interacciones
  const interacciones = readCsv('interacciones_depuradas.csv').map((r) => ({
    id_interaccion: r.id_interaccion,
    id_usuario: r.id_usuario,
    id_canal: toIntOrNull(r.id_canal),
    id_tipo: toIntOrNull(r.id_tipo),
    id_tema: toIntOrNull(r.id_tema),
    id_dispositivo: toIntOrNull(r.id_dispositivo),
    timestamp_utc: r.timestamp_utc,
    texto: toStrOrNull(r.texto),
    sentimiento: toFloatOrNull(r.sentimiento) ?? 0,
    reacciones_recibidas: toIntOrNull(r.reacciones_recibidas) ?? 0,
    origen_carga: r.origen_carga || 'etl',
    creado_en: r.creado_en || new Date().toISOString(),
    actualizado_en: r.actualizado_en || new Date().toISOString(),
  }));
  await uploadCollection('interacciones', interacciones, (r) => r.id_interaccion, 10, upsert);

  // 4. Relación interaccion_etiqueta
  const puente = readCsv('interaccion_etiqueta_depurada.csv').map((r) => ({
    id_doc: r.id_doc,
    id_interaccion: r.id_interaccion,
    id_etiqueta: r.id_etiqueta,
  }));
  await uploadCollection('interaccion_etiqueta', puente, (r) => r.id_doc, 10, upsert);

  console.log('[Import] Carga completada. Reinicia el servidor (o llama GET /api/cache/refresh) para cargar la caché en RAM.');
  process.exit(0);
}

main().catch((err) => {
  console.error('[Import] Error fatal:', err);
  process.exit(1);
});
