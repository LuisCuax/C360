const express = require('express');
const { listAllDocuments } = require('../config/appwrite');
const { verifyJWT } = require('../middlewares/authMiddleware');
const { getCacheItem } = require('../services/cacheService');

const router = express.Router();

const toSortedArray = (map, limit = Infinity) =>
  Array.from(map.entries())
    .map(([nombre, count]) => ({ nombre, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);

/**
 * GET /api/dashboard/resumen
 * Calcula KPIs generales y distribuciones compactas para la pantalla principal.
 */
router.get('/resumen', verifyJWT, async (_req, res) => {
  try {
    const [usuariosDocs, interaccionesDocs] = await Promise.all([
      listAllDocuments('usuarios'),
      listAllDocuments('interacciones'),
    ]);

    let totalUsuarios = 0;
    let activos = 0;
    let enRiesgo = 0;
    let inactivos = 0;
    let sumaSentimientoUsuarios = 0;

    for (const u of usuariosDocs) {
      totalUsuarios += 1;
      if (u.estatus === 'activo') activos += 1;
      else if (u.estatus === 'en_riesgo') enRiesgo += 1;
      else if (u.estatus === 'inactivo') inactivos += 1;

      if (typeof u.sentimiento_promedio === 'number') {
        sumaSentimientoUsuarios += u.sentimiento_promedio;
      }
    }

    let totalInteracciones = 0;
    let sumaSentimientoInteracciones = 0;
    let countSentimientoInteracciones = 0;

    const canalCounts = new Map();
    const temaCounts = new Map();
    const tipoCounts = new Map();
    const dispositivoCounts = new Map();

    for (const inter of interaccionesDocs) {
      totalInteracciones += 1;

      if (typeof inter.sentimiento === 'number') {
        sumaSentimientoInteracciones += inter.sentimiento;
        countSentimientoInteracciones += 1;
      }

      const canalNombre = getCacheItem('canales', inter.id_canal)?.nombre || `Canal ${inter.id_canal}`;
      canalCounts.set(canalNombre, (canalCounts.get(canalNombre) || 0) + 1);

      const temaNombre = getCacheItem('temas', inter.id_tema)?.nombre || `Tema ${inter.id_tema}`;
      temaCounts.set(temaNombre, (temaCounts.get(temaNombre) || 0) + 1);

      const tipoNombre = getCacheItem('tipos_interaccion', inter.id_tipo)?.nombre || `Tipo ${inter.id_tipo}`;
      tipoCounts.set(tipoNombre, (tipoCounts.get(tipoNombre) || 0) + 1);

      const dispNombre = getCacheItem('dispositivos', inter.id_dispositivo)?.nombre || `Dispositivo ${inter.id_dispositivo}`;
      dispositivoCounts.set(dispNombre, (dispositivoCounts.get(dispNombre) || 0) + 1);
    }

    const sentimientoPromedio =
      countSentimientoInteracciones > 0
        ? Number((sumaSentimientoInteracciones / countSentimientoInteracciones).toFixed(3))
        : totalUsuarios > 0
          ? Number((sumaSentimientoUsuarios / totalUsuarios).toFixed(3))
          : 0;

    return res.json({
      totalUsuarios,
      activos,
      enRiesgo,
      inactivos,
      totalInteracciones,
      sentimientoPromedio,
      distribucionCanal: toSortedArray(canalCounts),
      distribucionTema: toSortedArray(temaCounts),
      distribucionTipo: toSortedArray(tipoCounts),
      distribucionDispositivo: toSortedArray(dispositivoCounts),
      distribucionEstatus: [
        { nombre: 'activo', count: activos },
        { nombre: 'en riesgo', count: enRiesgo },
        { nombre: 'inactivo', count: inactivos },
      ],
    });
  } catch (err) {
    console.error('[Dashboard] Error obteniendo resumen:', err);
    return res.status(500).json({ error: 'Error al calcular indicadores del dashboard' });
  }
});

function getPeriodoCutoff(periodo, anchorMs) {
  const DAY = 24 * 60 * 60 * 1000;
  switch (periodo) {
    case '1d':
      return anchorMs - DAY;
    case '1w':
      return anchorMs - 7 * DAY;
    case '1m':
      return anchorMs - 30 * DAY;
    case '1y':
      return anchorMs - 365 * DAY;
    default:
      return null;
  }
}

/**
 * GET /api/dashboard/analitica
 * Calcula patrones de participación, línea temporal real por fecha, sentimiento por canal, demografía y top etiquetas.
 */
router.get('/analitica_legacy', verifyJWT, async (req, res) => {
  try {
    const periodo = String(req.query.periodo || 'all').trim();

    const [usuariosDocs, interaccionesDocs, bridgeDocs] = await Promise.all([
      listAllDocuments('usuarios'),
      listAllDocuments('interacciones'),
      listAllDocuments('interaccion_etiqueta'),
    ]);

    // Encontrar la fecha más reciente en las interacciones para anclar los filtros relativos
    let maxTimestampMs = 0;
    for (const inter of interaccionesDocs) {
      if (inter.timestamp_utc) {
        const ms = new Date(inter.timestamp_utc).getTime();
        if (!Number.isNaN(ms) && ms > maxTimestampMs) {
          maxTimestampMs = ms;
        }
      }
    }
    const anchorMs = maxTimestampMs > 0 ? maxTimestampMs : Date.now();
    const cutoffMs = getPeriodoCutoff(periodo, anchorMs);

    // Patrones de participación de usuarios
    let totalArtistas = 0;
    let totalOutliers = 0;
    let sumMensajes30d = 0;
    let sumReacciones30d = 0;
    let totalEventosAsistidos = 0;
    let totalComisiones = 0;

    const rangoEdadCounts = new Map();
    const especieCounts = new Map();
    const interesCounts = new Map();
    const paisCounts = new Map();

    for (const u of usuariosDocs) {
      if (u.es_artista === true) totalArtistas += 1;
      if (u.es_outlier_actividad === true) totalOutliers += 1;
      sumMensajes30d += Number(u.mensajes_30d) || 0;
      sumReacciones30d += Number(u.reacciones_30d) || 0;
      totalEventosAsistidos += Number(u.eventos_asistidos) || 0;
      totalComisiones += Number(u.comisiones_compradas) || 0;

      if (u.rango_edad) {
        rangoEdadCounts.set(u.rango_edad, (rangoEdadCounts.get(u.rango_edad) || 0) + 1);
      }
      if (u.especie_fursona) {
        especieCounts.set(u.especie_fursona, (especieCounts.get(u.especie_fursona) || 0) + 1);
      }
      if (u.interes_principal) {
        interesCounts.set(u.interes_principal, (interesCounts.get(u.interes_principal) || 0) + 1);
      }
      if (u.consentimiento_datos === true && u.id_ubicacion) {
        // Preferir el país denormalizado si está presente; resolver el catálogo como fallback.
        const pais = u.pais || getCacheItem('ubicaciones', u.id_ubicacion)?.pais;
        if (pais) {
          paisCounts.set(pais, (paisCounts.get(pais) || 0) + 1);
        }
      }
    }

    const totalUsers = usuariosDocs.length || 1;
    const cutoff30dMs = anchorMs - 30 * 24 * 60 * 60 * 1000;
    let interacciones30d = 0;
    let publicaciones30d = 0;

    // Patrones de interacciones (serie temporal real por fecha, sentimiento por canal, temas, dispositivos)
    const serieMap = new Map();
    const canalSentSum = new Map();
    const canalSentCount = new Map();
    const temaCounts = new Map();
    const dispositivoCounts = new Map();
    const tipoCounts = new Map();
    let totalReaccionesInteracciones = 0;
    let totalInteraccionesPeriodo = 0;

    for (const inter of interaccionesDocs) {
      totalReaccionesInteracciones += Number(inter.reacciones_recibidas) || 0;

      if (inter.timestamp_utc) {
        const d = new Date(inter.timestamp_utc);
        const ms = d.getTime();
        if (!Number.isNaN(ms)) {
          if (cutoffMs === null || ms >= cutoffMs) {
            // Para 1 día agrupar por fecha + hora; para otros periodos agrupar por fecha (YYYY-MM-DD)
            const iso = d.toISOString();
            const bucketKey = periodo === '1d' ? `${iso.slice(0, 13)}:00` : iso.slice(0, 10);

            if (!serieMap.has(bucketKey)) {
              serieMap.set(bucketKey, {
                fecha: bucketKey,
                count: 0,
                sentSum: 0,
                sentCount: 0,
                horas: new Array(24).fill(0),
              });
            }
            const entry = serieMap.get(bucketKey);
            entry.count += 1;
            entry.horas[d.getUTCHours()] += 1;
            if (typeof inter.sentimiento === 'number') {
              entry.sentSum += inter.sentimiento;
              entry.sentCount += 1;
            }
            totalInteraccionesPeriodo += 1;
          }
        }
      }

      const canalNombre = getCacheItem('canales', inter.id_canal)?.nombre || `Canal ${inter.id_canal}`;
      if (typeof inter.sentimiento === 'number') {
        canalSentSum.set(canalNombre, (canalSentSum.get(canalNombre) || 0) + inter.sentimiento);
        canalSentCount.set(canalNombre, (canalSentCount.get(canalNombre) || 0) + 1);
      }

      const temaNombre = getCacheItem('temas', inter.id_tema)?.nombre || `Tema ${inter.id_tema}`;
      temaCounts.set(temaNombre, (temaCounts.get(temaNombre) || 0) + 1);

      const dispNombre = getCacheItem('dispositivos', inter.id_dispositivo)?.nombre || `Dispositivo ${inter.id_dispositivo}`;
      dispositivoCounts.set(dispNombre, (dispositivoCounts.get(dispNombre) || 0) + 1);

      const tipoNombre = getCacheItem('tipos_interaccion', inter.id_tipo)?.nombre || `Tipo ${inter.id_tipo}`;
      tipoCounts.set(tipoNombre, (tipoCounts.get(tipoNombre) || 0) + 1);

      if (inter.timestamp_utc) {
        const ms = new Date(inter.timestamp_utc).getTime();
        if (!Number.isNaN(ms) && ms >= cutoff30dMs) {
          interacciones30d += 1;
          if (String(tipoNombre).toLowerCase() === 'publicacion' || Number(inter.id_tipo) === 4) {
            publicaciones30d += 1;
          }
        }
      }
    }

    const sentimientoPorCanal = Array.from(canalSentSum.entries())
      .map(([nombre, sum]) => ({
        nombre,
        promedio: Number((sum / (canalSentCount.get(nombre) || 1)).toFixed(3)),
      }))
      .sort((a, b) => b.promedio - a.promedio);

    // Top etiquetas desde interaccion_etiqueta
    const tagCounts = new Map();
    for (const b of bridgeDocs) {
      const tagNombre = getCacheItem('etiquetas', b.id_etiqueta)?.nombre || String(b.id_etiqueta);
      tagCounts.set(tagNombre, (tagCounts.get(tagNombre) || 0) + 1);
    }

    const topPaises = toSortedArray(paisCounts, 1);
    const paisMasPopular = topPaises.length ? topPaises[0].nombre : 'N/A';

    return res.json({
      resumenParticipacion: {
        totalUsuarios: usuariosDocs.length,
        totalArtistas,
        porcentajeArtistas: Number(((totalArtistas / totalUsers) * 100).toFixed(1)),
        promedioMensajes30d: Number((sumMensajes30d / totalUsers).toFixed(1)),
        promedioInteracciones30d: Number((interacciones30d / totalUsers).toFixed(2)),
        promedioPublicaciones30d: Number((publicaciones30d / totalUsers).toFixed(2)),
        promedioInteraccionesPorPersona: Number((interaccionesDocs.length / totalUsers).toFixed(2)),
        paisMasPopular,
        promedioReacciones30d: Number((sumReacciones30d / totalUsers).toFixed(1)),
        totalEventosAsistidos,
        totalComisiones,
        totalOutliers,
        totalReaccionesInteracciones,
      },
      interaccionesPorFecha,
      periodoHora: periodo,
      totalInteraccionesPeriodo,
      sentimientoPorCanal,
      distribucionRangoEdad: toSortedArray(rangoEdadCounts),
      topEspecies: toSortedArray(especieCounts, 8),
      topIntereses: toSortedArray(interesCounts, 8),
      topEtiquetas: toSortedArray(tagCounts, 12),
      distribucionTema: toSortedArray(temaCounts),
      distribucionDispositivo: toSortedArray(dispositivoCounts),
      distribucionTipo: toSortedArray(tipoCounts),
    });
  } catch (err) {
    console.error('[Analitica] Error calculando analítica:', err);
    return res.status(500).json({ error: 'Error al calcular métricas analíticas' });
  }
});

/**
 * GET /api/dashboard/analitica
 * Calcula patrones de participación, horarios, sentimiento por canal, demografía y top etiquetas.
 */
router.get('/analitica', verifyJWT, async (req, res) => {
  try {
    const [usuariosDocs, interaccionesDocs, bridgeDocs] = await Promise.all([
      listAllDocuments('usuarios'),
      listAllDocuments('interacciones'),
      listAllDocuments('interaccion_etiqueta'),
    ]);

    const periodo = String(req.query.periodo || 'all').trim();
    let maxTimestampMs = 0;
    for (const inter of interaccionesDocs) {
      const ms = inter.timestamp_utc ? new Date(inter.timestamp_utc).getTime() : NaN;
      if (!Number.isNaN(ms) && ms > maxTimestampMs) maxTimestampMs = ms;
    }
    const anchorMs = maxTimestampMs || Date.now();
    const cutoffMs = getPeriodoCutoff(periodo, anchorMs);

    // Patrones de participación de usuarios
    let totalArtistas = 0;
    let totalOutliers = 0;
    let sumMensajes30d = 0;
    let sumReacciones30d = 0;
    let totalEventosAsistidos = 0;
    let totalComisiones = 0;

    const rangoEdadCounts = new Map();
    const especieCounts = new Map();
    const interesCounts = new Map();
    const paisCounts = new Map();

    for (const u of usuariosDocs) {
      if (u.es_artista === true) totalArtistas += 1;
      if (u.es_outlier_actividad === true) totalOutliers += 1;
      sumMensajes30d += Number(u.mensajes_30d) || 0;
      sumReacciones30d += Number(u.reacciones_30d) || 0;
      totalEventosAsistidos += Number(u.eventos_asistidos) || 0;
      totalComisiones += Number(u.comisiones_compradas) || 0;

      if (u.rango_edad) {
        rangoEdadCounts.set(u.rango_edad, (rangoEdadCounts.get(u.rango_edad) || 0) + 1);
      }
      if (u.especie_fursona) {
        especieCounts.set(u.especie_fursona, (especieCounts.get(u.especie_fursona) || 0) + 1);
      }
      if (u.interes_principal) {
        interesCounts.set(u.interes_principal, (interesCounts.get(u.interes_principal) || 0) + 1);
      }
      if (u.consentimiento_datos === true && u.id_ubicacion) {
        const pais = u.pais || getCacheItem('ubicaciones', u.id_ubicacion)?.pais;
        if (pais) {
          paisCounts.set(pais, (paisCounts.get(pais) || 0) + 1);
        }
      }
    }

    const totalUsers = usuariosDocs.length || 1;
    const cutoff30dMs = anchorMs - 30 * 24 * 60 * 60 * 1000;
    let interacciones30d = 0;
    let publicaciones30d = 0;

    // Patrones de interacciones (horas, sentimiento por canal, temas, dispositivos)
    const horasCounts = new Array(24).fill(0);
    const canalSentSum = new Map();
    const canalSentCount = new Map();
    const temaCounts = new Map();
    const dispositivoCounts = new Map();
    const tipoCounts = new Map();
    let totalReaccionesInteracciones = 0;

    for (const inter of interaccionesDocs) {
      totalReaccionesInteracciones += Number(inter.reacciones_recibidas) || 0;

      if (inter.timestamp_utc) {
        const d = new Date(inter.timestamp_utc);
        if (!Number.isNaN(d.getTime())) {
          horasCounts[d.getUTCHours()] += 1;
        }
      }

      const canalNombre = getCacheItem('canales', inter.id_canal)?.nombre || `Canal ${inter.id_canal}`;
      if (typeof inter.sentimiento === 'number') {
        canalSentSum.set(canalNombre, (canalSentSum.get(canalNombre) || 0) + inter.sentimiento);
        canalSentCount.set(canalNombre, (canalSentCount.get(canalNombre) || 0) + 1);
      }

      const temaNombre = getCacheItem('temas', inter.id_tema)?.nombre || `Tema ${inter.id_tema}`;
      temaCounts.set(temaNombre, (temaCounts.get(temaNombre) || 0) + 1);

      const dispNombre = getCacheItem('dispositivos', inter.id_dispositivo)?.nombre || `Dispositivo ${inter.id_dispositivo}`;
      dispositivoCounts.set(dispNombre, (dispositivoCounts.get(dispNombre) || 0) + 1);

      const tipoNombre = getCacheItem('tipos_interaccion', inter.id_tipo)?.nombre || `Tipo ${inter.id_tipo}`;
      tipoCounts.set(tipoNombre, (tipoCounts.get(tipoNombre) || 0) + 1);

      if (inter.timestamp_utc) {
        const ms = new Date(inter.timestamp_utc).getTime();
        if (!Number.isNaN(ms) && ms >= cutoff30dMs && ms <= anchorMs) {
          interacciones30d += 1;
          if (String(tipoNombre).toLowerCase() === 'publicacion' || Number(inter.id_tipo) === 4) {
            publicaciones30d += 1;
          }
        }
      }
    }

    // Usuarios sin actividad registrada en la ventana cuentan como cero.
    const promedioInteracciones30d = interacciones30d / totalUsers;
    const promedioPublicaciones30d = publicaciones30d / totalUsers;

    // Preparar la serie temporal según el filtro seleccionado.
    const serieMap = new Map();
    let totalInteraccionesPeriodo = 0;
    for (const inter of interaccionesDocs) {
      if (!inter.timestamp_utc) continue;
      const d = new Date(inter.timestamp_utc);
      const ms = d.getTime();
      if (Number.isNaN(ms) || (cutoffMs !== null && ms < cutoffMs) || ms > anchorMs) continue;
      const iso = d.toISOString();
      const bucketKey = periodo === '1d' ? `${iso.slice(0, 13)}:00` : iso.slice(0, 10);
      if (!serieMap.has(bucketKey)) serieMap.set(bucketKey, { fecha: bucketKey, count: 0, sentSum: 0, sentCount: 0, horas: new Array(24).fill(0) });
      const entry = serieMap.get(bucketKey);
      entry.count += 1;
      entry.horas[d.getUTCHours()] += 1;
      if (typeof inter.sentimiento === 'number') { entry.sentSum += inter.sentimiento; entry.sentCount += 1; }
      totalInteraccionesPeriodo += 1;
    }

    const interaccionesPorFecha = Array.from(serieMap.values()).sort((a, b) => a.fecha.localeCompare(b.fecha)).map((entry) => {
      let peakHour = 0;
      entry.horas.forEach((count, hour) => { if (count > entry.horas[peakHour]) peakHour = hour; });
      return { fecha: entry.fecha, count: entry.count, sentimientoPromedio: entry.sentCount ? Number((entry.sentSum / entry.sentCount).toFixed(3)) : 0, horaPico: `${String(peakHour).padStart(2, '0')}:00 UTC` };
    });

    const sentimientoPorCanal = Array.from(canalSentSum.entries())
      .map(([nombre, sum]) => ({
        nombre,
        promedio: Number((sum / (canalSentCount.get(nombre) || 1)).toFixed(3)),
      }))
      .sort((a, b) => b.promedio - a.promedio);

    // Top etiquetas desde interaccion_etiqueta
    const tagCounts = new Map();
    for (const b of bridgeDocs) {
      const tagNombre = getCacheItem('etiquetas', b.id_etiqueta)?.nombre || String(b.id_etiqueta);
      tagCounts.set(tagNombre, (tagCounts.get(tagNombre) || 0) + 1);
    }

    const topPaises = toSortedArray(paisCounts, 1);
    const paisMasPopular = topPaises.length ? topPaises[0].nombre : 'N/A';

    return res.json({
      resumenParticipacion: {
        totalUsuarios: usuariosDocs.length,
        totalArtistas,
        porcentajeArtistas: Number(((totalArtistas / totalUsers) * 100).toFixed(1)),
        promedioMensajes30d: Number((sumMensajes30d / totalUsers).toFixed(1)),
        promedioInteracciones30d: Number(promedioInteracciones30d.toFixed(2)),
        promedioPublicaciones30d: Number(promedioPublicaciones30d.toFixed(2)),
        promedioInteraccionesPorPersona: Number((interaccionesDocs.length / totalUsers).toFixed(2)),
        paisMasPopular,
        promedioReacciones30d: Number((sumReacciones30d / totalUsers).toFixed(1)),
        totalEventosAsistidos,
        totalComisiones,
        totalOutliers,
        totalReaccionesInteracciones,
      },
      interaccionesPorFecha,
      periodoHora: periodo,
      totalInteraccionesPeriodo,
      sentimientoPorCanal,
      distribucionRangoEdad: toSortedArray(rangoEdadCounts),
      distribucionPais: toSortedArray(paisCounts),
      topEspecies: toSortedArray(especieCounts, 8),
      topIntereses: toSortedArray(interesCounts, 8),
      topEtiquetas: toSortedArray(tagCounts, 12),
      distribucionTema: toSortedArray(temaCounts),
      distribucionDispositivo: toSortedArray(dispositivoCounts),
      distribucionTipo: toSortedArray(tipoCounts),
    });
  } catch (err) {
    console.error('[Analitica] Error calculando analítica:', err);
    return res.status(500).json({ error: 'Error al calcular métricas analíticas' });
  }
});

module.exports = router;
