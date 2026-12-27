/** The times and time zones of a line-up as people write them, and the moments they stand for. No Vue, no requests. */

const MINUTE = 60_000;
export const DAY = 24 * 60 * MINUTE;

/** People write the winter name of their zone all year, so each name means the place's clock on that day. */
const PLACES = {
    'America/New_York': ['EST', 'EDT', 'ET', 'EAST COAST', 'EASTERN TIME'],
    'America/Chicago': ['CST', 'CDT', 'CT'],
    'America/Denver': ['MST', 'MDT', 'MT'],
    'America/Los_Angeles': ['PST', 'PDT', 'PT', 'WEST COAST', 'PACIFIC TIME'],
    'America/Sao_Paulo': ['BRT'],
    'Europe/London': ['BST'],
    'Europe/Lisbon': ['WET', 'WEST'],
    'Europe/Paris': ['CET', 'CEST'],
    'Europe/Helsinki': ['EET', 'EEST'],
    'Europe/Moscow': ['MSK'],
    'Asia/Tokyo': ['JST'],
    'Asia/Seoul': ['KST'],
    'Australia/Sydney': ['AEST', 'AEDT'],
    'Pacific/Auckland': ['NZST', 'NZDT'],
    UTC: ['UTC', 'GMT']
};
const PLACE_OF = new Map(Object.entries(PLACES).flatMap(([place, names]) => names.map((name) => [name, place])));
/**
 * Zones that are known to be one, but not which: `IST` alone is three. Their times are left out rather than read in
 * another zone. Ones that are words too, such as `CAT` and `PET`, are not here, as they may be a name.
 */
const UNREAD_ZONES =
    'IST HST HDT AKST AKDT AST ADT NST NDT AWST ACST ACDT SGT MYT HKT PHT ICT WIB WITA PKT NPT MMT GST TRT IRST SAST CLT CLST UYT'.split(
        ' '
    );

const ALL_NAMES = [...PLACE_OF.keys(), ...UNREAD_ZONES];
const oneOf = (names) => names.toSorted((a, b) => b.length - a.length).join('|');
const LONG_NAMES = ALL_NAMES.filter((name) => name.length > 2);
/** Right after a time a zone may be in small letters too: `8pm est`. A small `west` is a word. */
const AFTER_TIME = oneOf([
    ...ALL_NAMES,
    ...LONG_NAMES.filter((name) => name !== 'WEST').map((name) => name.toLowerCase()),
    'East Coast',
    'West Coast',
    'Eastern Time',
    'Pacific Time'
]);

const PART_OF_HOUR = String.raw`(?:[:.]?(?:00|15|30|45)|\.(?:50?|75))?h?(?![\p{L}\d]|[:.]\d)`;
const NO_TIME = String.raw`(?!\s*(?:[aApP]\.?[mM]\b|(?:${AFTER_TIME})(?![\p{L}\d])))`;
const AHEAD = String.raw`\s?\+\s?\d{1,2}${PART_OF_HOUR}`;
/**
 * After a time a minus may as well be the dash of a span, so there is no offset in `20:00 UTC-21:00 UTC`,
 * `8PM UTC-9PM` and `10:00 UTC - 2 Names`.
 */
const BEHIND = String.raw`\s?[-−–](?:0?\d|1[0-2])${PART_OF_HOUR}${NO_TIME}`;
/** In a text a dash with spaces mostly goes on with something else: `UTC - 5 DJs`, `Doors 20:00 UTC - 02:00`. */
const BEHIND_IN_TEXT = String.raw`(?:\s?[-−–]\d{1,2}${PART_OF_HOUR}|(?<!(?:\d|[aApP]\.?[mM])\s*\p{L}{3})\s[-−–]\s(?:0?\d|1[0-2])${PART_OF_HOUR}(?=\s*(?:[).,:;/]|$)))${NO_TIME}`;
const NONE_IN_TEXT = String.raw`\s?(?:[-−–]|\+\s?)(?!\d{1,2}(?::\d{2}|\s*[aApP]\.?[mM]\b|\s+\p{L}))\d[\d:.]*`;
/** `none` is what is no zone, and not UTC either: `UTC+99`. */
const zonePattern = (names, behind, none) =>
    String.raw`(?:(?:UTC|GMT|utc|gmt)(?:(?<offset>${AHEAD}|${behind})|(?<none>${none}))|(?<name>${names})(?![\p{L}\d]))`;

const ONE_ZONE = zonePattern(AFTER_TIME, BEHIND, String.raw`\s?\+\s?\d[\d:.]*`);
const ZONE = new RegExp(String.raw`\s*[([]?${ONE_ZONE}`, 'uy');
/** The other zone of `EST/EDT` and `EST (UTC-5)`, but not the one of `6PM EST (CET 12AM)`. */
const SECOND_ZONE = new RegExp(String.raw`\s*(?:/|\((?!\s*\p{L}+\s+\d))\s*${ONE_ZONE}`, 'uy');
const ZONE_WITH_TIME = new RegExp(String.raw`\s*\((?:${AFTER_TIME})\s+\d[^()]*\)`, 'uy');
const CLOSING = /\s?[)\]]/y;
/** `8PM EST time - Name` */
const WORD_TIME = /\s+(?:time|onwards?)(?=\s*(?:[^\p{L}\p{N}\s]|$))/iuy;

/** In a text `WEST` is a direction, as in `US WEST`, `WET` is wet, and `PT` may be a language. */
const NAMES_IN_TEXT = oneOf(LONG_NAMES.filter((name) => name !== 'WEST' && name !== 'WET'));
const SHORT_NAMES = oneOf(ALL_NAMES.filter((name) => name.length === 2));
const SHORT_IN_TEXT = String.raw`(?<=(?:\b(?:[tT]imes?|TIMES?|in|IN)|\d|[aApP]\.?[mM])[\s:([]*)(?:${SHORT_NAMES})`;
/** `EST-PST` names two zones; `PT-BR` and `Est. 2021` none. */
const NO_ZONE = String.raw`(?!-(?!(?:${oneOf(ALL_NAMES)})\b)\p{L})(?!\.?\s*(?:19|20)\d{2}(?![\d:.]))`;
const ZONE_IN_TEXT = new RegExp(
    String.raw`(?<![\p{L}\d])${zonePattern(`${NAMES_IN_TEXT}|${SHORT_IN_TEXT}`, BEHIND_IN_TEXT, NONE_IN_TEXT)}${NO_ZONE}`,
    'gmu'
);

const TIME = /(\d{1,2})(?:([:.h：∶])(\d{2}))?(?:\s*([ap])\.?m\b\.?)?(?!\d)/iy;
/** `20:00 hrs` */
const WORD_HOURS = /\s?(?:h|hrs?|hours)\b/iy;
/** The start of `10-11PM`. With spaces it may be the number of a line. */
const BARE_HOUR = /(\d{1,2})(?=[-–—]\d)/y;
/** The end of `8PM-9 EST`. */
const BARE_END = /(\d{1,2})(?![\d:.])/y;
const RANGE = /\s*(?:[-–—~]|(?:to|until|till?)\b)\s*/iy;
const NEXT_TIME = /[\s/|,()•·=&]*/y;
/** `10PM until close` */
const OPEN_END =
    /\s*(?:-\s*late|(?:until|till?|to)\s+(?:late|close|closing|(?:the\s)?end))(?=\s*(?:[^\p{L}\p{N}\s]|$))/iuy;
const TIME_WITH_OFFSET =
    /(\d{1,2})(?:[:.](\d{2}))?(?:\s*[ap]\.?m\b\.?)?\s*[([]?(?:UTC|GMT)\s?[-−–](\d{1,2}:\d{2})(?!\d)/gi;
const DISCORD_TIME = /<t:(\d{9,11})(?::\w)?>/y;
/** Bullets, and the number of a line: `1. 20:00`. */
const LINE_START = /[^\p{L}\p{N}<]*(?:\d{1,2}[.)]\s+)?[^\p{L}\p{N}<]*/uy;
const BEFORE_NAME = /^[\s\-–—|:>•·~)=\]*,;/→➜➤»]+/u;
const BEFORE_NOTE = /\s(?:[-–—|•~]|\/\/)\s/;
/** `8PM EST Fridays` is a schedule. */
const ONLY_A_DAY = /^(?:(?:on|every|each)\s+)?(?:sun|mon|tues|wednes|thurs|fri|satur)days?$/i;
const ONLY_A_DATE = /^\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?\.?$/;

/** @typedef {number | string | null} Zone Minutes ahead of UTC, a place's name, or null for one that is not read */
/**
 * @typedef {{ minutes: number; hour: number; half?: string; isDotted?: boolean; zone?: Zone } | { ms: number }} Clock
 *   `half` is `a` or `p`; `isDotted` is `20.30`, which may be a date
 */
/**
 * @typedef {object} Line
 * @property {Clock} start
 * @property {Clock | null} end
 * @property {string} name
 * @property {string} note
 * @property {Zone[]} zones Each that its times are in, the first one first
 * @property {string} rest What follows the times
 */

/** Reads a line from its start, one pattern after another. */
class Reader {
    /**
     * @param {string} text
     * @param {Offsets} offsets
     */
    constructor(text, offsets) {
        this.text = text;
        this.offsets = offsets;
        this.at = 0;
    }
    take(pattern) {
        pattern.lastIndex = this.at;
        const match = pattern.exec(this.text);
        if (match) {
            this.at = pattern.lastIndex;
        }
        return match;
    }
    get rest() {
        return this.text.slice(this.at);
    }
}

/** What a text says besides its zones. */
export const withoutZones = (text) => text.replaceAll(ZONE_IN_TEXT, ' ');

/** @returns {Zone} The zone that `zonePattern` has found */
function zoneOf({ groups: { offset, name } }) {
    if (name) {
        return PLACE_OF.get(name.toUpperCase()) ?? null;
    }
    if (!offset) {
        return null;
    }
    const [sign, ...digits] = offset.replace(/[\sh]/g, '');
    const [, hours, part = '0'] = /^(\d{1,2})(?:[:.]?(\d{2})|\.5)?$/.exec(digits.join(''));
    // `5.5` hours are 5:30.
    const minutes = digits.join('').endsWith('.5') ? 30 : ({ 50: 30, 75: 45 }[part] ?? Number(part));
    const ahead = Number(hours) * 60 + minutes;
    if (ahead > 14 * 60) {
        return null;
    }
    return sign === '+' ? ahead : -ahead;
}

/** What several names of a zone mean together: an offset says it best, and `EST/PST` may be either. */
function commonOf(zones) {
    const offsets = zones.filter((zone) => typeof zone === 'number');
    const different = new Set(offsets.length ? offsets : zones);
    return different.size === 1 ? [...different][0] : null;
}

const withoutZero = (time) => time.replace(/^0(?=\d)/, '');

/**
 * What the `9:00` of `8:00 UTC-9:00` is, which only the other lines say: an offset is behind different times, and when
 * a set ends another one starts.
 *
 * @typedef {{ repeated: Set<string>; areEnds: boolean }} Offsets
 * @param {string} text
 * @returns {Offsets}
 */
export function offsetsIn(text) {
    const timesOf = new Map();
    const times = new Set();
    for (const [, hour, minute = '00', offset] of text.matchAll(TIME_WITH_OFFSET)) {
        const time = withoutZero(`${hour}:${minute}`);
        const key = withoutZero(offset);
        times.add(time);
        timesOf.set(key, (timesOf.get(key) ?? new Set()).add(time));
    }
    const offsets = [...timesOf.keys()];
    return {
        repeated: new Set(offsets.filter((offset) => timesOf.get(offset).size > 1)),
        areEnds: offsets.length > 1 && offsets.some((offset) => times.has(offset))
    };
}

/**
 * @param {string | undefined} offset
 * @param {number} hour Of the time before it
 * @param {Offsets} offsets
 * @returns {'offset' | 'end' | 'unclear'}
 */
function kindOf(offset, hour, { repeated, areEnds }) {
    const [, said, end, minute] = /^\s?[-−–]((\d{1,2}):(\d{2}))$/.exec(offset ?? '') ?? [];
    if (!said) {
        return 'offset';
    }
    const isRepeated = repeated.has(withoutZero(said));
    if (areEnds) {
        return isRepeated ? 'unclear' : 'end';
    }
    // `20:00 UTC-10:00` would be 14 hours, but `10:00 UTC-1:00` may be three.
    const hours = (Number(end) - hour + 24) % (hour > 12 ? 24 : 12);
    const mayBeEnd = hours <= 3 && (hours > 0 || minute !== '00');
    return mayBeEnd && !isRepeated ? 'unclear' : 'offset';
}

/** @returns {Zone | undefined} */
function readZone(reader, hour) {
    const zones = [];
    for (let match = reader.take(ZONE); match; match = reader.take(SECOND_ZONE)) {
        const { offset } = match.groups;
        // In brackets there is no end: `20:00 (UTC-10:00)`.
        const kind = /[([]/.test(match[0]) ? 'offset' : kindOf(offset, hour, reader.offsets);
        if (kind === 'end') {
            reader.at -= offset.length;
            zones.push('UTC');
            break;
        }
        zones.push(kind === 'unclear' ? null : zoneOf(match));
        reader.take(CLOSING);
    }
    if (zones.length) {
        reader.take(WORD_TIME);
    }
    return zones.length ? commonOf(zones) : undefined;
}

/** `01.12` is as likely a date, unless a zone or AM or PM is with it. */
const mayBeDate = ({ isDotted, half, zone }) => Boolean(isDotted) && !half && zone === undefined;

/** @returns {Clock | null} */
function readClock(reader) {
    const discord = reader.take(DISCORD_TIME);
    if (discord) {
        return { ms: Number(discord[1]) * 1000 };
    }
    const from = reader.at;
    const match = reader.take(TIME);
    const [hour, minute, half] = [Number(match?.[1]), Number(match?.[3] ?? 0), match?.[4]?.toLowerCase()];
    // A bare number is not a time.
    const isTime = match && (match[3] || half) && minute < 60 && (half ? hour >= 1 && hour <= 12 : hour <= 24);
    if (!isTime) {
        reader.at = from;
        return null;
    }
    if (!half) {
        reader.take(WORD_HOURS);
    }
    const zone = readZone(reader, hour);
    // `1h30 of techno` is how long.
    if (/^\dh/i.test(match[0]) && !half && zone === undefined) {
        reader.at = from;
        return null;
    }
    const hours = half ? (hour % 12) + (half === 'p' ? 12 : 0) : hour;
    return { minutes: hours * 60 + minute, hour, half, isDotted: match[2] === '.', zone };
}

/** @returns {Clock | null} */
function readBareHour(reader) {
    const from = reader.at;
    const hour = Number(reader.take(BARE_HOUR)?.[1] ?? Number.NaN);
    if (hour <= 24) {
        return { minutes: hour * 60, hour };
    }
    reader.at = from;
    return null;
}

/** @returns {Clock | null} */
function readBareEnd(reader, start) {
    const from = reader.at;
    const hour = Number((start.half && reader.take(BARE_END)?.[1]) || Number.NaN);
    const zone = hour >= 1 && hour <= 12 ? readZone(reader, hour) : undefined;
    if (zone !== undefined) {
        return { minutes: hour * 60, hour, zone };
    }
    reader.at = from;
    return null;
}

/** Gives a time without AM or PM the one of the other end of its span, or the opposite where that is out of order. */
function withHalfOf(clock, other, isInOrder) {
    if (!other.half || clock.half || !(clock.hour >= 1 && clock.hour <= 12)) {
        return clock;
    }
    const inHalf = (half) => ({ ...clock, half, minutes: (clock.minutes % 720) + (half === 'p' ? 720 : 0) });
    const same = inHalf(other.half);
    return isInOrder(same.minutes, other.minutes) ? same : inHalf(other.half === 'p' ? 'a' : 'p');
}

/** Without what is not known, so that it can be spread over a default. */
export const definedOf = (clock) =>
    Object.fromEntries(Object.entries(clock).filter(([, value]) => value !== undefined));

/** @returns {{ start: Clock; end: Clock | null; mayBeDate?: boolean } | null} */
function readSpan(reader) {
    const lineAt = reader.at;
    const fullStart = readClock(reader);
    const saidStart = fullStart ?? readBareHour(reader);
    if (!saidStart) {
        return null;
    }
    const from = reader.at;
    const saidEnd = reader.take(RANGE) && (readClock(reader) ?? readBareEnd(reader, saidStart));
    if (!saidEnd) {
        reader.at = fullStart ? from : lineAt;
        return fullStart && { start: fullStart, end: null, mayBeDate: mayBeDate(fullStart) };
    }
    // In `10:00-11:00PM` the half is of both, in `11:00-12:00AM` it is not.
    const start = withHalfOf(saidStart, saidEnd, (minutes, endMinutes) => minutes <= endMinutes);
    const end = withHalfOf(saidEnd, saidStart, (minutes, startMinutes) => minutes > startMinutes);
    // In `20:00 - 21:00 CET` the zone is of both.
    return {
        start: { zone: end.zone, ...definedOf(start) },
        end: { zone: start.zone, ...definedOf(end) },
        // `19.12 - 20:00 CET`, or `10-12.12`; in `23.30-00.30 CET` both are written as times.
        mayBeDate: saidEnd.isDotted ? end.zone === undefined && mayBeDate(saidEnd) : mayBeDate(saidStart)
    };
}

/** Whether a time says, in a zone that is read, which moment it is. */
export const hasZone = (clock) => (clock.zone ?? null) !== null;

/** The same moment is often given in several zones; the one that never changes with the season is the safest. */
function pickSpan(spans) {
    return (
        spans.find(({ start }) => 'ms' in start) ??
        spans.find(({ start }) => start.zone === 'UTC' || typeof start.zone === 'number') ??
        spans.find(({ start }) => hasZone(start)) ??
        spans[0]
    );
}

/**
 * @param {string} line
 * @param {Offsets} [offsets] What `offsetsIn` has found in the whole text
 * @returns {Line | null} Nothing for one that does not start with a time and go on with a name
 */
export function readLine(line, offsets = offsetsIn(line)) {
    const reader = new Reader(line, offsets);
    reader.take(LINE_START);
    const spans = [];
    for (let span = readSpan(reader); span;) {
        spans.push(span);
        reader.take(ZONE_WITH_TIME);
        const from = reader.at;
        reader.take(NEXT_TIME);
        span = readSpan(reader);
        if (!span) {
            reader.at = from;
        }
    }
    reader.take(OPEN_END);
    const [name, ...notes] = reader.rest
        .replace(BEFORE_NAME, '')
        .split(BEFORE_NOTE)
        .map((part) => part.trim())
        .filter(Boolean);
    const isName = name && !ONLY_A_DAY.test(name) && !ONLY_A_DATE.test(name);
    if (!isName || !spans.length || spans[0].mayBeDate) {
        return null;
    }
    const { start, end } = pickSpan(spans);
    const zones = spans.map((span) => span.start.zone).filter((zone) => zone !== undefined);
    return { start, end, name, note: notes.join(' - '), zones, rest: reader.rest };
}

const formats = new Map();
/** Minutes a zone is ahead of UTC at a moment. */
function offsetAt(zone, ms) {
    if (typeof zone === 'number') {
        return zone;
    }
    if (!formats.has(zone)) {
        formats.set(
            zone,
            new Intl.DateTimeFormat('en-US', {
                timeZone: zone,
                hourCycle: 'h23',
                year: 'numeric',
                month: 'numeric',
                day: 'numeric',
                hour: 'numeric',
                minute: 'numeric'
            })
        );
    }
    const parts = Object.fromEntries(
        formats
            .get(zone)
            .formatToParts(ms)
            .map(({ type, value }) => [type, Number(value)])
    );
    const local = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
    return Math.round((local - ms) / MINUTE);
}

/** The moments at which a zone's clock shows `local`: two when daylight saving ends and the hour comes twice. */
function momentsAt(zone, local) {
    const offsets = new Set([offsetAt(zone, local - DAY), offsetAt(zone, local + DAY)]);
    const moments = [...offsets]
        .map((offset) => ({ offset, ms: local - offset * MINUTE }))
        .filter(({ offset, ms }) => offsetAt(zone, ms) === offset)
        .map(({ ms }) => ms);
    // A time that daylight saving skips is read as if the clock had not changed yet.
    return moments.length ? moments : [local - offsetAt(zone, local - DAY) * MINUTE];
}

/** Every moment from `fromMs` until before `toMs` at which a clock shows this time. */
export function momentsOf(clock, fromMs, toMs) {
    if ('ms' in clock) {
        return clock.ms >= fromMs && clock.ms < toMs ? [clock.ms] : [];
    }
    if (!hasZone(clock)) {
        return [];
    }
    const moments = [];
    for (let day = Math.floor(fromMs / DAY) * DAY - DAY; day < toMs + DAY; day += DAY) {
        for (const ms of momentsAt(clock.zone, day + clock.minutes * MINUTE)) {
            if (ms >= fromMs && ms < toMs && !moments.includes(ms)) {
                moments.push(ms);
            }
        }
    }
    return moments;
}

/** Which half of the day a list's times without AM or PM are in, where others in the same zone have it. */
const otherHalfOf = (clock) => ({ ...clock, minutes: (clock.minutes + 720) % 1440 });

/**
 * @param {Clock[]} clocks The times of a list
 * @returns {(clock: Clock) => Clock[]} What each may be: one time, or two for the `9:00` after an `8:00 PM`
 */
export function readingsIn(clocks) {
    const inZone = (zone) => clocks.filter((clock) => !('ms' in clock) && clock.zone === zone);
    const isTwelveHour = (clock) => !clock.half && clock.hour >= 1 && clock.hour <= 12;
    return (clock) => {
        const isUnsaid =
            !('ms' in clock) &&
            isTwelveHour(clock) &&
            inZone(clock.zone).some(({ half }) => half) &&
            inZone(clock.zone).every((other) => other.half || isTwelveHour(other));
        return isUnsaid ? [clock, otherHalfOf(clock)] : [clock];
    };
}

const localOf = (zone, ms) => ms + offsetAt(zone, ms) * MINUTE;

/** Which day it is in a zone, counted from 1 January 1970. */
export const dayOf = (zone, ms) => Math.floor(localOf(zone, ms) / DAY);

/** When a day that `dayOf` has counted starts. */
export const startOfDay = (zone, day) => momentsAt(zone, day * DAY)[0];

/** Whether a clock's time is earlier in the day than a moment is. */
export const isEarlierInDay = ({ minutes, zone }, ms) => minutes * MINUTE < localOf(zone, ms) - dayOf(zone, ms) * DAY;

/**
 * The zone the text is about when its times have none, as under `Set times (EST)`; none when it names several, unless
 * they are the same at the event, such as `EST / UTC-5`.
 *
 * @param {string[]} rows Its lines without a time
 * @param {Line[]} lines Its lines with one
 * @param {number} atMs
 * @returns {Zone | undefined}
 */
export function zoneOfText(rows, lines, atMs) {
    const text = [...rows, ...lines.map(({ rest }) => rest)].join('\n');
    const zones = [...[...text.matchAll(ZONE_IN_TEXT)].map(zoneOf), ...lines.flatMap((line) => line.zones)];
    if (zones.includes(null) || new Set(zones.map((zone) => offsetAt(zone, atMs))).size !== 1) {
        return undefined;
    }
    return zones.find((zone) => typeof zone === 'string') ?? zones[0];
}
