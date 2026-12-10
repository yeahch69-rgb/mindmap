import { Language } from '../types';
import { resolveKoreanLunarToSolar } from './anniversaryUtils';
import { addDaysYmd, formatYmd } from './calendarUtils';

export type HolidayCountry = 'jp' | 'kr';
export type HolidayDisplayTarget = 'jp' | 'kr' | 'both' | 'off';
export type HolidayRedDayScope = 'jp' | 'kr' | 'both';

export interface CalendarHolidayPrefs {
  displayTarget: HolidayDisplayTarget;
  redDayScope: HolidayRedDayScope;
}

export const DEFAULT_CALENDAR_HOLIDAY_PREFS: CalendarHolidayPrefs = {
  displayTarget: 'both',
  redDayScope: 'both',
};

export interface StatutoryHolidayRecord {
  key: string;
  date: string; // YYYY-MM-DD
  country: HolidayCountry;
  canonicalId?: string;
  nameKo: string;
  nameJa: string;
  nameEn: string;
}

export interface LocalizedStatutoryHoliday {
  key: string;
  date: string;
  countries: HolidayCountry[];
  name: string;
  labelWithFlag: string;
  isRedDay: boolean;
}

const jpYearCache = new Map<number, Map<string, StatutoryHolidayRecord[]>>();
const krYearCache = new Map<number, Map<string, StatutoryHolidayRecord[]>>();

export function getHolidayPrefsStorageKey(userId?: number | null): string {
  return userId ? `pj_calendar_holiday_prefs_u_${userId}` : 'pj_calendar_holiday_prefs_guest';
}

export function loadCalendarHolidayPrefs(userId?: number | null): CalendarHolidayPrefs {
  try {
    const raw = localStorage.getItem(getHolidayPrefsStorageKey(userId));
    if (!raw) return DEFAULT_CALENDAR_HOLIDAY_PREFS;
    const parsed = JSON.parse(raw) as Partial<CalendarHolidayPrefs>;
    const displayTarget: HolidayDisplayTarget =
      parsed.displayTarget === 'jp' ||
      parsed.displayTarget === 'kr' ||
      parsed.displayTarget === 'both' ||
      parsed.displayTarget === 'off'
        ? parsed.displayTarget
        : DEFAULT_CALENDAR_HOLIDAY_PREFS.displayTarget;
    const redDayScope: HolidayRedDayScope =
      parsed.redDayScope === 'jp' || parsed.redDayScope === 'kr' || parsed.redDayScope === 'both'
        ? parsed.redDayScope
        : DEFAULT_CALENDAR_HOLIDAY_PREFS.redDayScope;
    return { displayTarget, redDayScope };
  } catch {
    return DEFAULT_CALENDAR_HOLIDAY_PREFS;
  }
}

export function saveCalendarHolidayPrefs(prefs: CalendarHolidayPrefs, userId?: number | null): void {
  try {
    localStorage.setItem(getHolidayPrefsStorageKey(userId), JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

function getUtcDayOfWeek(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function getNthWeekdayOfMonthYmd(year: number, month1Based: number, weekday: number, nth: number): string {
  const firstDow = new Date(Date.UTC(year, month1Based - 1, 1)).getUTCDay();
  const offset = (weekday - firstDow + 7) % 7;
  const day = 1 + offset + (nth - 1) * 7;
  return formatYmd(year, month1Based - 1, day);
}

function getVernalEquinoxDay(year: number): number {
  if (year >= 1980 && year <= 2099) {
    return Math.floor(20.8431 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
  }
  if (year >= 1900 && year < 1980) {
    return Math.floor(20.8357 + 0.242194 * (year - 1980) - Math.floor((year - 1983) / 4));
  }
  return 20;
}

function getAutumnalEquinoxDay(year: number): number {
  if (year >= 1980 && year <= 2099) {
    return Math.floor(23.2488 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
  }
  if (year >= 1900 && year < 1980) {
    return Math.floor(23.2588 + 0.242194 * (year - 1980) - Math.floor((year - 1983) / 4));
  }
  return 23;
}

/**
 * Compute Japanese statutory holidays (国民の祝日 + 振替休日 + 国民の休日) for a given calendar year.
 */
export function getJpHolidaysByYear(year: number): Map<string, StatutoryHolidayRecord[]> {
  const cached = jpYearCache.get(year);
  if (cached) return cached;

  const baseHolidays = new Map<string, StatutoryHolidayRecord[]>();
  const addBase = (
    date: string,
    key: string,
    nameKo: string,
    nameJa: string,
    nameEn: string,
    canonicalId?: string
  ) => {
    const list = baseHolidays.get(date) || [];
    list.push({ key: `${key}:${date}`, date, country: 'jp', canonicalId, nameKo, nameJa, nameEn });
    baseHolidays.set(date, list);
  };

  addBase(formatYmd(year, 0, 1), 'jp-new-year', '신정', '元日', "New Year's Day", 'new-year');

  if (year >= 2000) {
    addBase(
      getNthWeekdayOfMonthYmd(year, 1, 1, 2),
      'jp-coming-of-age',
      '성인의 날',
      '成人の日',
      'Coming of Age Day'
    );
  } else {
    addBase(formatYmd(year, 0, 15), 'jp-coming-of-age', '성인의 날', '成人の日', 'Coming of Age Day');
  }

  addBase(formatYmd(year, 1, 11), 'jp-foundation', '건국기념의 날', '建国記念の日', 'National Foundation Day');

  if (year >= 2020) {
    addBase(formatYmd(year, 1, 23), 'jp-emperor', '천황탄생일', '天皇誕生日', "Emperor's Birthday");
  } else if (year >= 1989 && year <= 2018) {
    addBase(formatYmd(year, 11, 23), 'jp-emperor', '천황탄생일', '天皇誕生日', "Emperor's Birthday");
  }

  addBase(
    formatYmd(year, 2, getVernalEquinoxDay(year)),
    'jp-vernal-equinox',
    '춘분의 날',
    '春分の日',
    'Vernal Equinox Day'
  );

  if (year >= 2007) {
    addBase(formatYmd(year, 3, 29), 'jp-showa', '쇼와의 날', '昭和の日', 'Showa Day');
  } else if (year >= 1989) {
    addBase(formatYmd(year, 3, 29), 'jp-greenery', '녹색의 날', 'みどりの日', 'Greenery Day');
  } else {
    addBase(formatYmd(year, 3, 29), 'jp-emperor', '천황탄생일', '天皇誕生日', "Emperor's Birthday");
  }

  if (year === 2019) {
    addBase('2019-05-01', 'jp-enthronement', '일왕 즉위일', '天皇の即位の日', 'Enthronement Day');
    addBase('2019-10-22', 'jp-enthronement-ceremony', '즉위례 정전의 의식', '即位礼正殿の儀', 'Enthronement Ceremony');
  }

  addBase(formatYmd(year, 4, 3), 'jp-constitution', '헌법기념일', '憲法記念日', 'Constitution Day');
  if (year >= 2007) {
    addBase(formatYmd(year, 4, 4), 'jp-greenery', '녹색의 날', 'みどりの日', 'Greenery Day');
  }
  addBase(formatYmd(year, 4, 5), 'jp-children', '어린이날', 'こどもの日', "Children's Day", 'children');

  if (year === 2020) {
    addBase('2020-07-23', 'jp-marine', '바다의 날', '海の日', 'Marine Day');
  } else if (year === 2021) {
    addBase('2021-07-22', 'jp-marine', '바다의 날', '海の日', 'Marine Day');
  } else if (year >= 2003) {
    addBase(getNthWeekdayOfMonthYmd(year, 7, 1, 3), 'jp-marine', '바다의 날', '海の日', 'Marine Day');
  } else if (year >= 1996) {
    addBase(formatYmd(year, 6, 20), 'jp-marine', '바다의 날', '海の日', 'Marine Day');
  }

  if (year === 2020) {
    addBase('2020-08-10', 'jp-mountain', '산의 날', '山の日', 'Mountain Day');
  } else if (year === 2021) {
    addBase('2021-08-08', 'jp-mountain', '산의 날', '山の日', 'Mountain Day');
  } else if (year >= 2016) {
    addBase(formatYmd(year, 7, 11), 'jp-mountain', '산의 날', '山の日', 'Mountain Day');
  }

  if (year >= 2003) {
    addBase(
      getNthWeekdayOfMonthYmd(year, 9, 1, 3),
      'jp-aged',
      '경로의 날',
      '敬老の日',
      'Respect for the Aged Day'
    );
  } else if (year >= 1966) {
    addBase(formatYmd(year, 8, 15), 'jp-aged', '경로의 날', '敬老の日', 'Respect for the Aged Day');
  }

  addBase(
    formatYmd(year, 8, getAutumnalEquinoxDay(year)),
    'jp-autumnal-equinox',
    '추분의 날',
    '秋分の日',
    'Autumnal Equinox Day'
  );

  if (year === 2020) {
    addBase('2020-07-24', 'jp-sports', '스포츠의 날', 'スポーツの日', 'Sports Day');
  } else if (year === 2021) {
    addBase('2021-07-23', 'jp-sports', '스포츠의 날', 'スポーツの日', 'Sports Day');
  } else if (year >= 2020) {
    addBase(getNthWeekdayOfMonthYmd(year, 10, 1, 2), 'jp-sports', '스포츠의 날', 'スポーツの日', 'Sports Day');
  } else if (year >= 2000) {
    addBase(
      getNthWeekdayOfMonthYmd(year, 10, 1, 2),
      'jp-sports',
      '체육의 날',
      '体育の日',
      'Health and Sports Day'
    );
  } else if (year >= 1966) {
    addBase(formatYmd(year, 9, 10), 'jp-sports', '체육의 날', '体育の日', 'Health and Sports Day');
  }

  addBase(formatYmd(year, 10, 3), 'jp-culture', '문화의 날', '文化の日', 'Culture Day');
  addBase(formatYmd(year, 10, 23), 'jp-labor', '근로감사의 날', '勤労感謝の日', 'Labor Thanksgiving Day');

  const result = new Map<string, StatutoryHolidayRecord[]>();
  for (const [date, list] of baseHolidays.entries()) {
    result.set(date, [...list]);
  }

  if (year >= 1973) {
    const sortedBaseDates = Array.from(baseHolidays.keys()).sort();
    for (const date of sortedBaseDates) {
      if (getUtcDayOfWeek(date) !== 0) continue;
      let candidate = addDaysYmd(date, 1);
      while (baseHolidays.has(candidate)) {
        candidate = addDaysYmd(candidate, 1);
      }
      if (!result.has(candidate)) {
        result.set(candidate, [
          {
            key: `jp-substitute:${candidate}`,
            date: candidate,
            country: 'jp',
            canonicalId: 'substitute',
            nameKo: '대체휴일',
            nameJa: '振替休日',
            nameEn: 'Substitute Holiday',
          },
        ]);
      }
    }
  }

  if (year >= 1988) {
    const sortedBaseDates = Array.from(baseHolidays.keys()).sort();
    for (const date of sortedBaseDates) {
      const middle = addDaysYmd(date, 1);
      const after = addDaysYmd(date, 2);
      if (
        baseHolidays.has(after) &&
        !baseHolidays.has(middle) &&
        !result.has(middle) &&
        getUtcDayOfWeek(middle) !== 0
      ) {
        result.set(middle, [
          {
            key: `jp-citizens:${middle}`,
            date: middle,
            country: 'jp',
            nameKo: '국민의 휴일',
            nameJa: '国民の休日',
            nameEn: "Citizen's Holiday",
          },
        ]);
      }
    }
  }

  jpYearCache.set(year, result);
  return result;
}

type KrSubstituteRule = 'none' | 'sun_only' | 'sat_sun';

interface KrBaseEntry {
  record: StatutoryHolidayRecord;
  subRule: KrSubstituteRule;
}

/**
 * Compute South Korean statutory holidays (관공서의 공휴일에 관한 규정 + 대체공휴일) for a given calendar year.
 * Uses korean-lunar-calendar (KARI standard) for Lunar New Year, Buddha's Birthday, and Chuseok.
 */
export function getKrHolidaysByYear(year: number): Map<string, StatutoryHolidayRecord[]> {
  const cached = krYearCache.get(year);
  if (cached) return cached;

  const baseByDate = new Map<string, KrBaseEntry[]>();
  const addBase = (
    date: string,
    key: string,
    nameKo: string,
    nameJa: string,
    nameEn: string,
    subRule: KrSubstituteRule,
    canonicalId?: string
  ) => {
    const list = baseByDate.get(date) || [];
    list.push({
      record: { key: `${key}:${date}`, date, country: 'kr', canonicalId, nameKo, nameJa, nameEn },
      subRule,
    });
    baseByDate.set(date, list);
  };

  // Jan 1: 신정 (no substitute holiday)
  addBase(formatYmd(year, 0, 1), 'kr-new-year', '신정', '新正', "New Year's Day", 'none', 'new-year');

  // Lunar New Year (설날 연휴: 음력 12월 말일, 1월 1일, 1월 2일)
  const seollal = resolveKoreanLunarToSolar(year, 1, 1, false);
  const seollalSubRule: KrSubstituteRule = year >= 2014 ? 'sun_only' : 'none';
  if (seollal) {
    const eve = addDaysYmd(seollal.solarDate, -1);
    const next = addDaysYmd(seollal.solarDate, 1);
    addBase(eve, 'kr-seollal-eve', '설날 연휴', 'ソルラル連休', 'Seollal Holiday', seollalSubRule);
    addBase(seollal.solarDate, 'kr-seollal', '설날', 'ソルラル', 'Seollal', seollalSubRule);
    addBase(next, 'kr-seollal-next', '설날 연휴', 'ソルラル連休', 'Seollal Holiday', seollalSubRule);
  }

  // Mar 1: 삼일절 (substitute since 2021-08 -> 2022+)
  addBase(
    formatYmd(year, 2, 1),
    'kr-samiljeol',
    '삼일절',
    '三一節',
    'Independence Movement Day',
    year >= 2022 ? 'sat_sun' : 'none'
  );

  // Lunar Apr 8: 부처님오신날 (substitute added May 2023 -> 2023+)
  const buddha = resolveKoreanLunarToSolar(year, 4, 8, false);
  if (buddha) {
    addBase(
      buddha.solarDate,
      'kr-buddha',
      '부처님오신날',
      '釈迦誕生日',
      "Buddha's Birthday",
      year >= 2023 ? 'sat_sun' : 'none'
    );
  }

  // May 5: 어린이날 (substitute since 2014)
  addBase(
    formatYmd(year, 4, 5),
    'kr-children',
    '어린이날',
    '子どもの日',
    "Children's Day",
    year >= 2014 ? 'sat_sun' : 'none',
    'children'
  );

  // Jun 6: 현충일 (no substitute holiday)
  addBase(formatYmd(year, 5, 6), 'kr-memorial', '현충일', '顕忠日', 'Memorial Day', 'none');

  // Aug 15: 광복절 (substitute since Aug 2021)
  addBase(
    formatYmd(year, 7, 15),
    'kr-liberation',
    '광복절',
    '光復節',
    'Liberation Day',
    year >= 2021 ? 'sat_sun' : 'none'
  );

  // Chuseok (추석 연휴: 음력 8월 14일, 15일, 16일)
  const chuseok = resolveKoreanLunarToSolar(year, 8, 15, false);
  const chuseokSubRule: KrSubstituteRule = year >= 2014 ? 'sun_only' : 'none';
  if (chuseok) {
    const eve = addDaysYmd(chuseok.solarDate, -1);
    const next = addDaysYmd(chuseok.solarDate, 1);
    addBase(eve, 'kr-chuseok-eve', '추석 연휴', '秋夕連休', 'Chuseok Holiday', chuseokSubRule);
    addBase(chuseok.solarDate, 'kr-chuseok', '추석', '秋夕', 'Chuseok', chuseokSubRule);
    addBase(next, 'kr-chuseok-next', '추석 연휴', '秋夕連休', 'Chuseok Holiday', chuseokSubRule);
  }

  // Oct 3: 개천절 (substitute since Aug 2021)
  addBase(
    formatYmd(year, 9, 3),
    'kr-foundation',
    '개천절',
    '開天節',
    'National Foundation Day',
    year >= 2021 ? 'sat_sun' : 'none'
  );

  // Oct 9: 한글날 (substitute since Aug 2021)
  addBase(
    formatYmd(year, 9, 9),
    'kr-hangul',
    '한글날',
    'ハングルの日',
    'Hangul Day',
    year >= 2021 ? 'sat_sun' : 'none'
  );

  // Dec 25: 성탄절 (substitute added May 2023)
  addBase(
    formatYmd(year, 11, 25),
    'kr-christmas',
    '성탄절',
    'クリスマス',
    'Christmas Day',
    year >= 2023 ? 'sat_sun' : 'none'
  );

  const result = new Map<string, StatutoryHolidayRecord[]>();
  const occupiedDates = new Set<string>();
  for (const [date, entries] of baseByDate.entries()) {
    result.set(
      date,
      entries.map((e) => e.record)
    );
    occupiedDates.add(date);
  }

  // Substitute holidays (대체공휴일)
  const sortedDates = Array.from(baseByDate.keys()).sort();
  for (const date of sortedDates) {
    const entries = baseByDate.get(date)!;
    const eligible = entries.filter((e) => e.subRule !== 'none');
    if (eligible.length === 0) continue;

    const dow = getUtcDayOfWeek(date);
    const overlapsOtherHoliday = entries.length > 1;
    const hitsSunday = dow === 0;
    const hitsSaturday = dow === 6 && eligible.some((e) => e.subRule === 'sat_sun');

    if (!overlapsOtherHoliday && !hitsSunday && !hitsSaturday) continue;

    let candidate = addDaysYmd(date, 1);
    while (
      getUtcDayOfWeek(candidate) === 0 ||
      getUtcDayOfWeek(candidate) === 6 ||
      occupiedDates.has(candidate)
    ) {
      candidate = addDaysYmd(candidate, 1);
    }

    occupiedDates.add(candidate);
    const list = result.get(candidate) || [];
    list.push({
      key: `kr-substitute:${candidate}`,
      date: candidate,
      country: 'kr',
      canonicalId: 'substitute',
      nameKo: '대체공휴일',
      nameJa: '振替休日',
      nameEn: 'Substitute Holiday',
    });
    result.set(candidate, list);
  }

  krYearCache.set(year, result);
  return result;
}

export function localizeHolidayName(record: StatutoryHolidayRecord, language: Language): string {
  if (language === 'ja') return record.nameJa;
  if (language === 'en') return record.nameEn;
  return record.nameKo;
}

function isCountryRedDay(country: HolidayCountry, prefs: CalendarHolidayPrefs): boolean {
  if (prefs.displayTarget === 'off') return false;
  if (prefs.displayTarget === 'jp') return country === 'jp';
  if (prefs.displayTarget === 'kr') return country === 'kr';
  // displayTarget === 'both'
  if (prefs.redDayScope === 'both') return true;
  return prefs.redDayScope === country;
}

function resolveMergedHolidayName(
  items: StatutoryHolidayRecord[],
  language: Language
): string {
  const canonicalId = items[0]?.canonicalId;
  if (items.length > 1 && canonicalId === 'substitute') {
    if (language === 'ja') return '振替休日';
    if (language === 'en') return 'Substitute Holiday';
    return '대체공휴일';
  }
  return localizeHolidayName(items[0], language);
}

/**
 * Returns localized statutory holidays indexed by YYYY-MM-DD for [rangeStart, rangeEnd]
 * according to the user's personal display & red-day preferences.
 * When JP and KR share the exact same holiday on the same date, merges them into one item
 * with `countries: ['jp', 'kr']` so both flags precede a single holiday title.
 */
export function getHolidaysForRange(
  rangeStart: string,
  rangeEnd: string,
  language: Language,
  prefs: CalendarHolidayPrefs
): Record<string, LocalizedStatutoryHoliday[]> {
  if (prefs.displayTarget === 'off') return {};

  const startYear = Number(rangeStart.slice(0, 4));
  const endYear = Number(rangeEnd.slice(0, 4));
  if (!Number.isInteger(startYear) || !Number.isInteger(endYear) || startYear > endYear) {
    return {};
  }

  const includeJp = prefs.displayTarget === 'jp' || prefs.displayTarget === 'both';
  const includeKr = prefs.displayTarget === 'kr' || prefs.displayTarget === 'both';

  const rawByDate: Record<string, StatutoryHolidayRecord[]> = {};
  const appendItems = (map: Map<string, StatutoryHolidayRecord[]>) => {
    for (const [date, items] of map.entries()) {
      if (date < rangeStart || date > rangeEnd) continue;
      if (!rawByDate[date]) rawByDate[date] = [];
      rawByDate[date].push(...items);
    }
  };

  for (let y = startYear; y <= endYear; y++) {
    if (includeJp) appendItems(getJpHolidaysByYear(y));
    if (includeKr) appendItems(getKrHolidaysByYear(y));
  }

  const out: Record<string, LocalizedStatutoryHoliday[]> = {};
  for (const [date, records] of Object.entries(rawByDate)) {
    const groups: StatutoryHolidayRecord[][] = [];
    const groupIdxByToken = new Map<string, number>();

    for (const rec of records) {
      const token = rec.canonicalId ? `c:${rec.canonicalId}` : `n:${localizeHolidayName(rec, language)}`;
      const existingIdx = groupIdxByToken.get(token);
      if (existingIdx !== undefined) {
        groups[existingIdx].push(rec);
      } else {
        groupIdxByToken.set(token, groups.length);
        groups.push([rec]);
      }
    }

    out[date] = groups.map((group) => {
      const countries: HolidayCountry[] = [];
      for (const rec of group) {
        if (!countries.includes(rec.country)) {
          countries.push(rec.country);
        }
      }
      const name = resolveMergedHolidayName(group, language);
      const flagsText = countries.map((c) => (c === 'jp' ? '🇯🇵' : '🇰🇷')).join(' ');
      return {
        key: group.map((g) => g.key).join('+'),
        date,
        countries,
        name,
        labelWithFlag: `${flagsText} ${name}`,
        isRedDay: group.some((g) => isCountryRedDay(g.country, prefs)),
      };
    });
  }

  return out;
}
