import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import db from './db.js';

// Per security best practices: read JWT secret from env or generate a strong ephemeral fallback in memory
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
const TOKEN_EXPIRY = '12h';

// Simple in-memory sliding-window rate limiter for auth and API protection
const rateLimitStore = new Map();

export function rateLimiter({ windowMs = 60_000, max = 120 } = {}) {
  return (req, res, next) => {
    const key = `${req.ip || 'local'}:${req.baseUrl || req.path}`;
    const now = Date.now();
    const record = rateLimitStore.get(key) || { count: 0, resetAt: now + windowMs };
    if (now > record.resetAt) {
      record.count = 0;
      record.resetAt = now + windowMs;
    }
    record.count += 1;
    rateLimitStore.set(key, record);
    if (record.count > max) {
      return res.status(429).json({ error: 'Rate limit exceeded. Please try again shortly.' });
    }
    return next();
  };
}

export function hashPassword(password) {
  return bcrypt.hashSync(password, 12);
}

export function verifyPassword(password, hash) {
  return bcrypt.compareSync(password, hash);
}

export function signToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role_name,
    },
    JWT_SECRET,
    { expiresIn: TOKEN_EXPIRY }
  );
}

export function verifyJwt(token) {
  return jwt.verify(token, JWT_SECRET);
}

export function getUserWithRoleById(userId) {
  return db.prepare(`
    SELECT u.id, u.name, u.email, u.department, u.phone, u.is_active, u.created_at, u.last_login_at,
           r.id AS role_id, r.name AS role_name, r.description AS role_description
    FROM users u
    JOIN roles r ON r.id = u.role_id
    WHERE u.id = ?
  `).get(userId);
}

export function getPermissionsForRole(roleId) {
  return db.prepare(`
    SELECT p.code
    FROM role_permissions rp
    JOIN permissions p ON p.id = rp.permission_id
    WHERE rp.role_id = ?
  `).all(roleId).map((row) => row.code);
}

export function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required. Missing Bearer token.' });
  }
  const token = authHeader.slice(7).trim();
  try {
    const payload = verifyJwt(token);
    const user = getUserWithRoleById(payload.sub);
    if (!user || !user.is_active) {
      return res.status(401).json({ error: 'User account is inactive or no longer exists.' });
    }
    user.permissions = getPermissionsForRole(user.role_id);
    req.user = user;
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
}

export function requireRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!allowedRoles.includes(req.user.role_name)) {
      return res.status(403).json({
        error: `Access denied. Required role: ${allowedRoles.join(' or ')}.`,
      });
    }
    return next();
  };
}

export function logAudit(user, action, resource, details = '', ip = '') {
  try {
    db.prepare(`
      INSERT INTO audit_logs (user_id, user_email, action, resource, details, ip_address)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(user?.id || null, user?.email || 'system', action, resource, details, ip);
  } catch (err) {
    console.error('Audit log error:', err.message);
  }
}

export function logLogin(userId, email, success, req) {
  try {
    db.prepare(`
      INSERT INTO login_logs (user_id, email, success, ip_address, user_agent)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      userId || null,
      email,
      success ? 1 : 0,
      req?.ip || 'unknown',
      String(req?.headers?.['user-agent'] || '').slice(0, 200)
    );
  } catch (err) {
    console.error('Login log error:', err.message);
  }
}
