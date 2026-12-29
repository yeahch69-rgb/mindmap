import type { NotificationPreferencesMap } from '../utils/notificationPreferences';

export type Language = 'ko' | 'ja' | 'en';

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  role?: 'USER' | 'ADMIN';
  fontSize?: string;
  mobileFontSize?: string;
  pushEnabled?: boolean;
  completedTours?: string[];
  notificationPrefs?: NotificationPreferencesMap;
}
