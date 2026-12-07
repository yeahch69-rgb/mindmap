import { Language } from '../../types';
import { MainNavTab } from '../../types/spaces';

export type HelpTabKey = MainNavTab | 'common';

export interface LocalizedText {
  ko: string;
  ja: string;
  en: string;
}

export type FeatureTone = 'emerald' | 'sky' | 'amber' | 'violet' | 'rose' | 'slate';
export type DevicePlatform = 'PC' | 'MOBILE' | 'ALL';

export interface ManualFeature {
  title: LocalizedText;
  badge?: LocalizedText;
  tone?: FeatureTone;
  description: LocalizedText;
  steps?: LocalizedText[];
}

export interface DeviceControlGuide {
  platform: DevicePlatform;
  title: LocalizedText;
  description: LocalizedText;
}

export interface PushRule {
  trigger: LocalizedText;
  recipients: LocalizedText;
  condition: LocalizedText;
}

export interface PermissionGuide {
  roleLabel: LocalizedText;
  roleTone: 'owner' | 'member';
  summary: LocalizedText;
  canDo: LocalizedText[];
  cannotDo: LocalizedText[];
}

export interface ManualTip {
  tone?: 'tip' | 'caution';
  text: LocalizedText;
}

export interface TabManualData {
  key: HelpTabKey;
  title: LocalizedText;
  subtitle: LocalizedText;
  overview: LocalizedText;
  overviewNotes: LocalizedText[];
  features: ManualFeature[];
  deviceControls: DeviceControlGuide[];
  pushRules: PushRule[];
  pushEmptyNote?: LocalizedText;
  permissions: PermissionGuide[];
  tips: ManualTip[];
}

export interface SpotlightTourStep {
  id: string;
  /** CSS selectors checked in order; first currently visible element is highlighted. Omit for centered card. */
  selectors?: string[];
  title: LocalizedText;
  description: LocalizedText;
  tip?: LocalizedText;
  /** Optional preferred popover placement on desktop */
  placement?: 'top' | 'bottom' | 'left' | 'right';
}

export function pickText(text: LocalizedText, language: Language): string {
  return text[language] || text.ko;
}
