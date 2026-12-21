const { randomUUID } = require('node:crypto');
const { performance } = require('node:perf_hooks');

function registrar(req, evento, campos = {}) {
  console.log(JSON.stringify({
    evento,
    solicitud: req.registro?.id,
    operacion: req.registro?.operacion || 'http',
    ...campos,
  }));
}

function registrarSolicitud(req, res, next) {
  req.registro = { id: randomUUID(), operacion: 'http' };
  res.setHeader('X-Request-ID', req.registro.id);
  const inicio = performance.now();
  const finalizar = (resultado) => registrar(req, 'solicitud', {
    resultado,
    codigo_http: resultado === 'interrumpida' ? undefined : res.statusCode,
    duracion_ms: Math.round(performance.now() - inicio),
  });
  res.once('finish', () => finalizar(res.statusCode >= 400 ? 'error' : 'correcto'));
  res.once('close', () => {
    if (!res.writableFinished) finalizar('interrumpida');
  });
  next();
}

function operacion(nombre) {
  return (req, _res, next) => {
    if (req.registro) req.registro.operacion = nombre;
    next();
  };
}

function registrarFallo(req, etapa, error) {
  const codigo = error?.code;
  const categoria = codigo === 'ENOENT' ? 'archivo_no_disponible'
    : codigo === 'EACCES' || codigo === 'EPERM' ? 'acceso_archivo'
    : codigo === 'ENOSPC' ? 'almacenamiento'
    : codigo === 'LIMIT_FILE_SIZE' ? 'limite_archivo'
    : 'error_interno';
  registrar(req, 'fallo_operativo', { etapa, categoria });
}

module.exports = { registrarSolicitud, operacion, registrarFallo };
