const estados = {
  aporte: new Set(['SIN EVALUAR', 'NO REVISADO', 'EN PAUSA', 'APROBADO', 'RECHAZADO']),
  descarga: new Set(['SIN EVALUAR', 'NO REVISADO', 'APROBADO', 'RECHAZADO']),
  proyecto: new Set(['SIN EVALUAR', 'EN REVISION', 'APROBADO', 'RECHAZADO']),
};

function estadoValido(value, dominio) {
  return estados[dominio].has(value);
}

function paginaValida(value) {
  if (value === undefined) return 1;
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  if (!/^[1-9]\d*$/.test(String(value))) return null;
  const page = Number(value);
  return Number.isSafeInteger(page) && page <= 178956971 ? page : null;
}

function idValido(value) {
  if (typeof value !== 'string' && !Number.isSafeInteger(value)) return false;
  return /^[1-9]\d{0,18}$/.test(String(value)) && BigInt(value) <= 9223372036854775807n;
}

function correoValido(value) {
  return typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(value);
}

module.exports = { estadoValido, paginaValida, idValido, correoValido };
