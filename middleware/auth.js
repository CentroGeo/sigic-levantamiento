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

function validarToken(req, res, next) {
  const token = /^Bearer ([^\s]+)$/i.exec(req.get('Authorization') || '')?.[1];
  if (!token) {
    return res.status(401).json({ message: 'Inicia sesión para continuar.' });
  }
  if (!issuer || !jwksUri) {
    return res.status(503).json({ message: 'El servicio de autenticación no está disponible.' });
  }

  jwt.verify(token, getKey, { issuer, algorithms: ['RS256'] }, (err, claims) => {
    if (err || claims?.typ !== 'Bearer' || !claims.sub || !Number.isFinite(claims.exp)
      || !clients.has(claims.azp) || typeof claims.email !== 'string'
      || !claims.email.trim() || claims.email_verified !== true) {
      return res.status(401).json({ message: 'La sesión no tiene una identidad válida para Levantamiento.' });
    }

    const roles = [claims.realm_access?.roles, claims.resource_access?.[claims.azp]?.roles]
      .flatMap(group => Array.isArray(group) ? group : []);
    req.user = {
      email: claims.email.trim(),
      puedeRevisarProyectos: roles.includes('levantamiento-admin') || roles.includes('administracion-superusuario'),
    };
    next();
  });
}

module.exports = { validarToken };
