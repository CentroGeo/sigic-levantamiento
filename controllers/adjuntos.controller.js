const fs = require('node:fs/promises');
const path = require('node:path');
const postgres = require('../postgres.db');
const { permisoRevision } = require('../helpers/permisoRevision');

const directory = path.resolve('uploads', 'levantamientos');
const types = {
  '.jpg': ['imagen', 'image/jpeg'], '.jpeg': ['imagen', 'image/jpeg'],
  '.png': ['imagen', 'image/png'], '.mp3': ['audio', 'audio/mpeg'], '.mp4': ['video', 'video/mp4'],
};
const proyectoPublico = 'p.activo IS TRUE AND p.es_privada IS FALSE';
const aportePublico = `${proyectoPublico} AND l.status = 'APROBADO'
  AND l.ocultar_ficha IS FALSE AND l.ubicacion_sensible IS FALSE`;

function idValido(id) {
  return /^[1-9]\d{0,18}$/.test(id || '') && BigInt(id) <= 9223372036854775807n;
}

function parsear(valor, fallback) {
  try {
    return typeof valor === 'string' ? JSON.parse(valor) : valor ?? fallback;
  } catch {
    return fallback;
  }
}

function adjuntos(valor) {
  const parsed = parsear(valor, []);
  return Array.isArray(parsed) ? parsed : [];
}

function adjunto(item) {
  const raw = typeof item === 'string' ? item : (item?.fileName || item?.path);
  if (typeof raw !== 'string') return null;
  const relative = raw.replace(/^(?:\.\/|\/)?uploads\/levantamientos\//, '');
  if (relative === raw || relative.includes('\\') || relative.includes(':')
    || /[\u0000-\u001f]/.test(relative)
    || relative.split('/').some(part => !part || part.startsWith('.'))) return null;
  const type = types[path.extname(relative).toLowerCase()];
  return type ? { relative, tipo: type[0], mime: type[1] } : null;
}

function noDisponible(res) {
  return res.status(404).json({ message: 'Recurso no disponible.' });
}

async function resolverArchivo(aporte, index) {
  const archivo = adjunto(adjuntos(aporte.media_array)[index]);
  if (!archivo) return null;

  // Los nombres históricos podían repetirse entre aportes.
  const nombre = path.basename(archivo.relative);
  const { rows } = await postgres.databasePool.query({
    text: `SELECT media_array FROM public.levantamientos
      WHERE id <> $1 AND (strpos(media_array, $2) > 0
        OR strpos(media_array, $3) > 0 OR strpos(media_array, chr(92) || 'u') > 0)`,
    values: [aporte.id, nombre, JSON.stringify(nombre).slice(1, -1)],
  });
  if (rows.some(row => adjuntos(row.media_array).some(item => adjunto(item)?.relative === archivo.relative))) return null;

  try {
    const root = await fs.realpath(directory);
    const expected = path.join(root, archivo.relative);
    const real = await fs.realpath(expected);
    if (real !== expected || !(await fs.stat(real)).isFile()) return null;
    return { ...archivo, real };
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  }
}

async function obtenerAportePublico(projectId, contributionId) {
  if (!idValido(projectId) || !idValido(contributionId)) return null;
  const { rows } = await postgres.databasePool.query({
    text: `SELECT l.id, l.media_array, l.respuestas_ficha FROM public.levantamientos l
      JOIN public.proyectos p ON p.id = l.id_proyecto
      WHERE p.id = $1 AND l.id = $2 AND ${aportePublico}`,
    values: [projectId, contributionId],
  });
  return rows[0];
}

async function proyectoEnVisor(req, res, next) {
  const projectId = req.params.id;
  if (!idValido(projectId)) return noDisponible(res);
  try {
    const { rows } = await postgres.databasePool.query({
      text: `SELECT p.id, p.nombre, p.objetivo, p.instrucciones, p.institucion, p.categoria, p.lider
        FROM public.proyectos p WHERE p.id = $1 AND ${proyectoPublico}`,
      values: [projectId],
    });
    if (!rows.length) return noDisponible(res);
    const { rows: aportes } = await postgres.databasePool.query({
      text: `SELECT l.id, l.latitud, l.longitud FROM public.levantamientos l
        JOIN public.proyectos p ON p.id = l.id_proyecto
        WHERE p.id = $1 AND ${aportePublico} AND l.latitud BETWEEN -90 AND 90
          AND l.longitud BETWEEN -180 AND 180 ORDER BY l.id`,
      values: [projectId],
    });
    res.set('Cache-Control', 'no-store');
    return res.json({
      proyecto: rows[0], aportes,
      resumen: { total: aportes.length },
    });
  } catch (error) {
    return next(error);
  }
}

async function fichaPublica(req, res, next) {
  try {
    const { id, contributionId } = req.params;
    const aporte = await obtenerAportePublico(id, contributionId);
    if (!aporte) return noDisponible(res);
    const multimedia = adjuntos(aporte.media_array).flatMap((item, index) => {
      const archivo = adjunto(item);
      return archivo ? [{
        tipo: archivo.tipo, mime: archivo.mime,
        url: `/projects/public/${id}/contributions/${contributionId}/media/${index}`,
      }] : [];
    });
    const respuestas = Object.values(parsear(aporte.respuestas_ficha, {}) || {})
      .filter(item => item && typeof item === 'object')
      .map(({ id_pregunta, pregunta, texto, respuesta }) => ({ id_pregunta, pregunta, texto, respuesta }));
    res.set('Cache-Control', 'no-store');
    return res.json({ id: aporte.id, multimedia, respuestas });
  } catch (error) {
    return next(error);
  }
}

function entregarAdjunto(esPublico) {
  return async (req, res, next) => {
    const { id, contributionId, index } = req.params;
    if (!/^(?:0|[1-9]\d{0,5})$/.test(index || '') || !idValido(id)) return noDisponible(res);
    try {
      let aporte;
      if (esPublico) {
        aporte = await obtenerAportePublico(id, contributionId);
      } else {
        const { rows } = await postgres.databasePool.query({
          text: `SELECT l.id, l.media_array FROM public.levantamientos l
            WHERE l.id = $2 AND (l.usuario_id = $1 OR ${permisoRevision('l')})`,
          values: [req.user.email, id],
        });
        aporte = rows[0];
      }
      if (!aporte) return noDisponible(res);
      const archivo = await resolverArchivo(aporte, Number(index));
      if (!archivo) return noDisponible(res);

      res.set({
        'Cache-Control': esPublico ? 'no-store' : 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Type': archivo.mime,
      });
      return res.sendFile(archivo.real, { cacheControl: false, lastModified: false }, error => {
        if (error) next(error);
      });
    } catch (error) {
      return next(error);
    }
  };
}

module.exports = { proyectoEnVisor, fichaPublica, entregarAdjunto };
