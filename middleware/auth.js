const jwt = require('jsonwebtoken');
const jwksClient = require('jwks-rsa');
require('dotenv').config();

const issuer = process.env.SOCIALACCOUNT_OIDC_ID_TOKEN_ISSUER;
const jwksUri = process.env.SOCIALACCOUNT_OIDC_CERTS;
const clients = new Set((process.env.LEVANTAMIENTO_OIDC_CLIENTS || 'sigic-admin,sigic-app')
  .split(',').map(client => client.trim()).filter(Boolean));
const client = jwksClient({ jwksUri });

function getKey(header, callback) {
  client.getSigningKey(header.kid, (err, key) => {
    if (err) return callback(err);
    callback(null, key.getPublicKey());
  });
}

// Consulta el perfil administrativo resuelto por Django (/administration/me/)
// para conceder privilegios a administradores y editores de la plataforma.
async function hasModuleAdministratorProfile(authHeader) {
  const url = process.env.SIGIC_ADMINISTRATION_ME_URL;
  if (!url) return false;
  try {
    const response = await fetch(url, { headers: { Authorization: authHeader }, signal: AbortSignal.timeout(3000) });
    if (!response.ok) return false;
    const profile = (await response.json())?.profile;
    return ['superuser', 'administrator'].includes(profile);
  } catch {
    return false;
  }
}

function validarToken(req, res, next) {
  const token = /^Bearer ([^\s]+)$/i.exec(req.get('Authorization') || '')?.[1];
  if (!token) {
    return res.status(401).json({ message: 'Inicia sesión para continuar.' });
  }
  if (!issuer || !jwksUri) {
    return res.status(503).json({ message: 'El servicio de autenticación no está disponible.' });
  }

  jwt.verify(token, getKey, { issuer, algorithms: ['RS256'] }, async (err, claims) => {
    if (err || claims?.typ !== 'Bearer' || !claims.sub || !Number.isFinite(claims.exp)
      || !clients.has(claims.azp) || typeof claims.email !== 'string'
      || !claims.email.trim() || claims.email_verified !== true) {
      return res.status(401).json({ message: 'La sesión no tiene una identidad válida para Levantamiento.' });
    }

    const roles = [claims.realm_access?.roles, claims.resource_access?.[claims.azp]?.roles]
      .flatMap(group => Array.isArray(group) ? group : []);
    const puedeRevisarProyectos = roles.includes('levantamiento-admin') ||
      roles.includes('administracion-superusuario') ||
      await hasModuleAdministratorProfile(req.get('Authorization'));
    req.user = {
      email: claims.email.trim(),
      puedeRevisarProyectos,
    };
    req.userEmail = req.user.email;
    req.isLevantamientoAdmin = puedeRevisarProyectos;
    next();
  });
}

module.exports = { validarToken };
