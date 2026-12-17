import { ApiError } from '../utils/ApiError.js';
import { verifyToken } from '../utils/token.js';

function readToken(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7) : null;
}

/** Requires a logged-in app user (customer or shopkeeper). */
export function requireUser(req, _res, next) {
  const token = readToken(req);
  if (!token) return next(new ApiError(401, 'Authentication required'));
  try {
    const payload = verifyToken(token);
    if (payload.type !== 'user') throw new Error('wrong token type');
    req.userId = payload.sub;
    next();
  } catch {
    next(new ApiError(401, 'Invalid or expired token'));
  }
}

/** Attaches req.userId if a valid user token is present; otherwise continues as guest. */
export function optionalUser(req, _res, next) {
  const token = readToken(req);
  if (!token) return next();
  try {
    const payload = verifyToken(token);
    if (payload.type === 'user') req.userId = payload.sub;
  } catch {
    // Ignore invalid/expired token for public routes
  }
  next();
}

/** Requires an admin-panel token. */
export function requireAdmin(req, _res, next) {
  const token = readToken(req);
  if (!token) return next(new ApiError(401, 'Authentication required'));
  try {
    const payload = verifyToken(token);
    if (payload.type !== 'admin') throw new Error('wrong token type');
    req.admin = { email: payload.sub };
    next();
  } catch {
    next(new ApiError(401, 'Invalid or expired admin token'));
  }
}
