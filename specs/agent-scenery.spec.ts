/**
 * The Agent Composer's seasonal scenery (`agent-scenery.feature.md`): which scene each season draws,
 * how a season is chosen, the words App Settings uses, and the room a scene may take above the
 * message box. No Zod here: the renderer imports it (strict Trusted Types).
 */

export const SEASONS = ['winter', 'spring', 'summer', 'autumn'] as const;
export type Season = (typeof SEASONS)[number];

/** What App Settings stores: a season kept all year, or the one the date gives. */
export const SEASON_CHOICES = ['automatic', ...SEASONS] as const;
export type SeasonChoice = (typeof SEASON_CHOICES)[number];

/**
 * Chrome preferences in `localStorage` (`app://app`, as the theme's). `shown` holds `off` once the user
 * turns the scenery off (missing or unreadable: on). `season` holds one of `SEASONS` (missing or
 * unreadable: automatic), and is kept while the scenery is off.
 */
export const SCENERY_STORAGE_KEYS = { shown: 'frost.scenery', season: 'frost.scenery.season' } as const;

export const SCENERY_TEXT = {
  switchLabel: 'Seasonal message box',
  switchHelp: 'A small scene for the season on the agent’s message box.',
  seasonLabel: 'Season',
  seasonHelp: 'Automatic follows the date where you are.',
  choices: { automatic: 'Automatic', winter: 'Winter', spring: 'Spring', summer: 'Summer', autumn: 'Autumn' } satisfies Record<SeasonChoice, string>,
} as const;

export const SCENERY_TEST_IDS = {
  canvas: 'agent-scenery',
  glow: 'agent-scenery-glow',
  switch: 'settings-scenery',
  season: 'settings-scenery-season',
} as const;

/**
 * Px above the message box. `low` is always the scene's own: the composer keeps that much clear, so no
 * reply, notice or card is ever under it. In an empty chat a scene may rise to `tall` over the blank
 * part of the thread, never over what is written there.
 */
export const SCENERY_ROOM = { low: 28, tall: 84 } as const;

/** A panel lower than this, inside its border, has no scenery: its height is for reading. */
export const SCENERY_MIN_PANEL_HEIGHT = 480;

/** How long after the last pointer move, key or focus in the chrome a scene comes to rest and stops drawing. */
export const SCENERY_REST_AFTER_MS = 30_000;

/** Meteorological seasons, north of the equator, by month (January first). */
const NORTH: readonly Season[] = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'];

/** IANA areas wholly south of the equator. */
const SOUTHERN_AREAS = ['Antarctica/', 'Australia/', 'America/Argentina/'] as const;

/**
 * The other IANA time zones south of the equator (tzdb's `zone.tab`: a negative latitude), with the older
 * names Chromium still reports for some of them. The system's time zone is the only thing that says where
 * the user is: frost never asks for a location here.
 */
export const SOUTHERN_TIME_ZONES: ReadonlySet<string> = new Set([
  ...['Blantyre', 'Brazzaville', 'Bujumbura', 'Dar_es_Salaam', 'Gaborone', 'Harare', 'Johannesburg', 'Kigali', 'Kinshasa', 'Luanda', 'Lubumbashi', 'Lusaka', 'Maputo', 'Maseru', 'Mbabane', 'Nairobi', 'Windhoek'].map((name) => `Africa/${name}`),
  ...['Araguaina', 'Asuncion', 'Bahia', 'Belem', 'Buenos_Aires', 'Campo_Grande', 'Catamarca', 'Cordoba', 'Coyhaique', 'Cuiaba', 'Eirunepe', 'Fortaleza', 'Guayaquil', 'Jujuy', 'La_Paz', 'Lima', 'Maceio', 'Manaus', 'Mendoza', 'Montevideo', 'Noronha', 'Porto_Velho', 'Punta_Arenas', 'Recife', 'Rio_Branco', 'Santarem', 'Santiago', 'Sao_Paulo'].map((name) => `America/${name}`),
  ...['Dili', 'Jakarta', 'Jayapura', 'Makassar', 'Pontianak'].map((name) => `Asia/${name}`),
  ...['South_Georgia', 'St_Helena', 'Stanley'].map((name) => `Atlantic/${name}`),
  ...['Antananarivo', 'Chagos', 'Christmas', 'Cocos', 'Comoro', 'Kerguelen', 'Mahe', 'Mauritius', 'Mayotte', 'Reunion'].map((name) => `Indian/${name}`),
  ...['Apia', 'Auckland', 'Bougainville', 'Chatham', 'Easter', 'Efate', 'Enderbury', 'Fakaofo', 'Fiji', 'Funafuti', 'Galapagos', 'Gambier', 'Guadalcanal', 'Kanton', 'Marquesas', 'Nauru', 'Niue', 'Norfolk', 'Noumea', 'Pago_Pago', 'Pitcairn', 'Port_Moresby', 'Rarotonga', 'Tahiti', 'Tongatapu', 'Wallis'].map((name) => `Pacific/${name}`),
]);

export const isSouthern = (timeZone: string): boolean => SOUTHERN_AREAS.some((area) => timeZone.startsWith(area)) || SOUTHERN_TIME_ZONES.has(timeZone);

/** The season `date` falls in, by its local month: half a year apart south of the equator. */
export const seasonOn = (date: Date, timeZone: string): Season => NORTH[(date.getMonth() + (isSouthern(timeZone) ? 6 : 0)) % 12]!;
