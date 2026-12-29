import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { db } from '../db/database.js';
import {
  NotificationPreferencesMap,
  parseNotificationPrefs,
} from '../utils/notificationPreferences.js';

export const JWT_SECRET = process.env.JWT_SECRET || 'standalone-project-journal-dev-secret-key';

export const VALID_TOUR_KEYS = new Set(['mindmap', 'calendar', 'thoughts', 'common']);

export function parseCompletedTours(raw: unknown): string[] {
  if (!raw) return [];
  try {
    const arr = Array.isArray(raw) ? raw : JSON.parse(String(raw));
    if (!Array.isArray(arr)) return [];
    const seen = new Set<string>();
    for (const item of arr) {
      if (typeof item === 'string' && VALID_TOUR_KEYS.has(item)) {
        seen.add(item);
      }
    }
    return Array.from(seen);
  } catch {
    return [];
  }
}

export interface AuthUserPayload {
  id: number;
  email: string;
  name: string;
  role: 'USER' | 'ADMIN';
  fontSize?: string;
  mobileFontSize?: string;
  pushEnabled?: boolean;
  completedTours?: string[];
  notificationPrefs?: NotificationPreferencesMap;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUserPayload;
    }
  }
}

export function signAuthToken(user: { id: number; email: string; name: string }): string {
  return jwt.sign({ id: user.id, email: user.email, name: user.name }, JWT_SECRET, {
    expiresIn: '180d',
  });
}

export function authenticateToken(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

  if (!token) {
    res.status(401).json({ error: '로그인이 필요합니다.' });
    return;
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET) as any;
    const row = db
      .prepare('SELECT id, email, name, role, font_size, mobile_font_size, push_enabled, completed_tours, notification_prefs_json FROM users WHERE id = ?')
      .get(Number(decoded.id)) as any;

    if (!row) {
      res.status(401).json({ error: '유효하지 않은 사용자입니다.' });
      return;
    }

    req.user = {
      id: Number(row.id),
      email: row.email,
      name: row.name,
      role: row.role === 'ADMIN' ? 'ADMIN' : 'USER',
      fontSize: String(row.font_size || '100'),
      mobileFontSize: String(row.mobile_font_size || '100'),
      pushEnabled: Boolean(row.push_enabled ?? 1),
      completedTours: parseCompletedTours(row.completed_tours),
      notificationPrefs: parseNotificationPrefs(row.notification_prefs_json),
    };
    next();
  } catch {
    res.status(401).json({ error: '세션이 만료되었습니다. 다시 로그인해 주세요.' });
  }
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.user || req.user.role !== 'ADMIN') {
    res.status(403).json({ error: '관리자 권한이 필요합니다.' });
    return;
  }
  next();
}
