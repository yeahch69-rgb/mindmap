import { CALENDAR_MANUAL, CALENDAR_TOUR_STEPS } from './calendarManual';
import { COMMON_MANUAL, COMMON_TOUR_STEPS } from './commonManual';
import { MINDMAP_MANUAL, MINDMAP_TOUR_STEPS } from './mindmapManual';
import { THOUGHTS_MANUAL, THOUGHTS_TOUR_STEPS } from './thoughtsManual';
import { HelpTabKey, SpotlightTourStep, TabManualData } from './types';

export * from './types';
export { CALENDAR_MANUAL, CALENDAR_TOUR_STEPS } from './calendarManual';
export { COMMON_MANUAL, COMMON_TOUR_STEPS } from './commonManual';
export { MINDMAP_MANUAL, MINDMAP_TOUR_STEPS } from './mindmapManual';
export { THOUGHTS_MANUAL, THOUGHTS_TOUR_STEPS } from './thoughtsManual';

export const HELP_MANUAL_MAP: Record<HelpTabKey, TabManualData> = {
  mindmap: MINDMAP_MANUAL,
  calendar: CALENDAR_MANUAL,
  thoughts: THOUGHTS_MANUAL,
  common: COMMON_MANUAL,
};

export const SPOTLIGHT_TOUR_MAP: Record<HelpTabKey, SpotlightTourStep[]> = {
  mindmap: MINDMAP_TOUR_STEPS,
  calendar: CALENDAR_TOUR_STEPS,
  thoughts: THOUGHTS_TOUR_STEPS,
  common: COMMON_TOUR_STEPS,
};

export function getTabManual(tab: HelpTabKey): TabManualData {
  return HELP_MANUAL_MAP[tab] || COMMON_MANUAL;
}

export function getTourSteps(tab: HelpTabKey): SpotlightTourStep[] {
  return SPOTLIGHT_TOUR_MAP[tab] || COMMON_TOUR_STEPS;
}
