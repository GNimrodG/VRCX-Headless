/** What the lines between the set times say: which day the next ones are on, or on which stage. No Vue, no requests. */

import { withoutZones } from './setClocks';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MONTH =
    '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

const NUMBERED = /\b(?:day|night)\s*#?(\d{1,2}|one|two|three|four)\b/gi;
const ORDINAL = /\b(?:(first|second|third|next|1st|2nd|3rd)\s(?:day|night)|(last)\sday)\b/gi;
/** Whole, or cut short where that cannot be a word: `Sun 27`, `SAT`, `Fri, Dec 25`, `Sat - Main stage`. */
const WEEKDAY = new RegExp(
    String.raw`\b(${WEEKDAYS.join('|')})(?:(?:s|nes|rs|ur)?day|(?:(?<=tue|wed)s|(?<=thu)rs?)?(?=\W*(?:\d|$|${MONTH}\b)|\s*[|:]|\s+[-–—]\s))\b`,
    'gi'
);
const MONTH_DAY = new RegExp(String.raw`\b${MONTH}\b\.?\s*(\d{1,2})(?:st|nd|rd|th)?\b`, 'gi');
const DAY_MONTH = new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th|\.)?\s*(?:of\s)?${MONTH}\b`, 'gi');
/** `26/27 December` */
const DAYS_MONTH = new RegExp(
    String.raw`\b(\d{1,2})(?:st|nd|rd|th|\.)?\s*(?:[-–/&+]|to|and)\s*(\d{1,2})(?:st|nd|rd|th|\.)?\s*(?:of\s)?${MONTH}\b`,
    'gi'
);
const MONTH_DAYS = new RegExp(
    String.raw`\b${MONTH}\b\.?\s*(\d{1,2})(?:st|nd|rd|th)?\s*(?:[-–/&+]|to|and)\s*(\d{1,2})(?:st|nd|rd|th)?(?![\d:]|\.\d)`,
    'gi'
);
const ISO_DATE = /\b\d{4}-(\d{2})-(\d{2})\b/g;
/** Either may be the month. */
const NUMBERS = /(?<![\d./-])(\d{1,2})[./-](\d{1,2})(?:[./-](?:\d{4}|\d{2}))?(?!\d)/g;

/** Round the clock is no day in July. */
const ALWAYS = /24\/7/g;
/** `4/4` is a beat, unless the event is on that day. */
const BEAT = /^(?:[2-7]\/[48]|10\/10)$/;
const TODAY = /^\W*(?:tonight|today)\b/i;
/** What a heading may say besides the day. */
const TIMES = /\b\d{1,2}(?:(?::\d{2})?\s*[ap]\.?m|:\d{2})\b/gi;
const LIST = /\b(?:set\s?times?|time\s?table|line[\s-]?up|schedule)\b/i;
/** Around the name of a day, but `Day 2` has them too. */
const FILLER_WORDS = /\b(?:day|night|for|on|the)\b/gi;
const BEFORE_DAY = /(?:^|[-–—|:•([,/])\s*$/;
const FILLER = new RegExp(String.raw`${LIST.source}|\b(?:20\d{2}|times?|from|djs?)\b`, 'gi');

const LEADING = /^(?:[^\p{L}\p{N}]|(?:on|the)\s)*/iu;
/** `Sunday, 27 December 2026` and `Day 2: Main stage` are headings; with more it is a sentence about a day. */
const MAX_OTHER_WORDS = 2;
/** What stands further above the first list is about the event, unless it is a day and no more. */
const HEADING_ROWS = 3;
const STAGE_WORD = /^(?:stage|room|floor|dancefloor|area|arena|hall|tent)$/i;
/** With more words around it, it is a remark such as `Back in the big room`. */
const MAX_STAGE_WORDS = 3;
const MAX_DAYS = 60;

/** @returns {number} Not one for `next` */
const numberOf = (name) =>
    ({ first: 1, second: 2, third: 3, one: 1, two: 2, three: 3, four: 4 })[name.toLowerCase()] ?? Number.parseInt(name);
const wordsOf = (row) => row.match(/[\p{L}\p{N}]+/gu) ?? [];
const dateOf = (day) => new Date(day * 24 * 60 * 60_000);
const isDate = (day, month, date) => dateOf(day).getUTCMonth() + 1 === month && dateOf(day).getUTCDate() === date;
const monthOf = (name) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;

/**
 * Each way to name a day, and whether that name is of a day of the event. `isCounted` ones are from the event's start.
 *
 * @type {{
 *     pattern: RegExp;
 *     isCounted?: boolean;
 *     isDay: (match: string[], day: number, event: EventDays) => boolean;
 * }[]}
 */
const NAMES_OF_DAYS = [
    {
        pattern: NUMBERED,
        isCounted: true,
        isDay: ([, number], day, event) => day === event.first + numberOf(number) - (event.number ?? 1)
    },
    {
        pattern: ORDINAL,
        isCounted: true,
        isDay: ([, name, isLast], day, event) =>
            day === (isLast ? event.lastCounted : event.first + numberOf(name) - (event.number ?? 1))
    },
    { pattern: WEEKDAY, isDay: ([, name], day) => WEEKDAYS[dateOf(day).getUTCDay()] === name.toLowerCase() },
    { pattern: MONTH_DAY, isDay: ([, month, date], day) => isDate(day, monthOf(month), Number(date)) },
    { pattern: DAY_MONTH, isDay: ([, date, month], day) => isDate(day, monthOf(month), Number(date)) },
    { pattern: ISO_DATE, isDay: ([, month, date], day) => isDate(day, Number(month), Number(date)) },
    {
        pattern: NUMBERS,
        isDay: ([, a, b], day) => isDate(day, Number(a), Number(b)) || isDate(day, Number(b), Number(a))
    }
];

/**
 * @typedef {object} EventDays Days as `dayOf` counts them
 * @property {number} first
 * @property {number} last
 * @property {number} lastCounted Without a last one that is only the end of the night before
 * @property {boolean} startsAtNight After midnight, so that it may be said to be on the evening before
 * @property {number} [number] Which one of several events, a day each, it is
 */
/**
 * @typedef {number | 'next' | 'event' | 'other' | 'unclear' | undefined} HeadingDay `next` when it is a later one, but
 *   not said which; `event` for today; `other` when it is none of the event's; `unclear` when a day is named, but maybe
 *   not that of the sets; nothing when no day is named
 */

/** One night is said to be on both its days: `26/27 December`. More than two are the event's. */
const nightOf = (from, to, month) => (Number(to) === Number(from) + 1 || Number(to) === 1 ? `${from} ${month}` : ' ');

/**
 * The days that a line names, and how many other words it has.
 *
 * @returns {{ names: any[]; others: number; isHeading: boolean; isUnclear: boolean }} `isUnclear` is a line that names
 *   one day, but goes on about something
 */
function headingOf(row) {
    const text = withoutZones(row.replaceAll(ALWAYS, ''))
        .replaceAll(DAYS_MONTH, (_, from, to, month) => nightOf(from, to, month))
        .replaceAll(MONTH_DAYS, (_, month, from, to) => nightOf(from, to, month))
        .replaceAll(TIMES, ' ')
        .replaceAll(FILLER, ' ')
        .replace(LEADING, '');
    const names = NAMES_OF_DAYS.map((name) => ({ ...name, matches: [...text.matchAll(name.pattern)] })).filter(
        ({ matches }) => matches.length
    );
    const left = names.reduce((rest, { pattern }) => rest.replaceAll(pattern, ' '), text);
    const others = wordsOf(left.replaceAll(FILLER_WORDS, ' ')).length;
    const isOnlyNumbers = names.every(({ pattern }) => pattern === NUMBERS);
    // `Friday & Saturday` is about the event, and `1/2 price` about the bar.
    const isOneDay = names.length > 0 && names.every(({ matches }) => matches.length === 1);
    const start = Math.min(...names.map(({ matches }) => matches[0].index));
    const isHeading =
        isOneDay &&
        BEFORE_DAY.test(text.slice(0, start).replaceAll(FILLER_WORDS, '')) &&
        others <= (isOnlyNumbers ? 0 : MAX_OTHER_WORDS);
    return { names, others, isHeading, isUnclear: isOneDay && !isHeading && !isOnlyNumbers };
}

const isOneDay = ({ first, lastCounted }) => first === lastCounted;

/** @returns {HeadingDay} */
function dayOfNames(names, event) {
    if (names.some(({ pattern, matches }) => pattern === ORDINAL && matches[0][1]?.toLowerCase() === 'next')) {
        return 'next';
    }
    // A date says it better than `Day 2`.
    const dates = names.filter(({ isCounted }) => !isCounted);
    if (!dates.length && isOneDay(event) && event.number === undefined) {
        return undefined;
    }
    const from = dates.length && event.startsAtNight ? event.first - 1 : event.first;
    const to = dates.length ? event.last : event.lastCounted;
    const days = Array.from({ length: Math.min(to - from + 1, MAX_DAYS) }, (_, i) => from + i);
    const said = dates.length ? dates : names;
    const found = days.filter((day) => said.every(({ matches, isDay }) => isDay(matches[0], day, event)));
    if (!found.length) {
        const isBeat = names.every(({ pattern, matches }) => pattern === NUMBERS && BEAT.test(matches[0][0]));
        return isBeat ? undefined : 'other';
    }
    return found.length > 1 ? 'next' : found[0];
}

/**
 * @param {string[]} rows The lines above some set times
 * @param {EventDays} event
 * @param {boolean} isFirst Whether there are no set times before them
 * @returns {HeadingDay} The day they name
 */
export function dayOfHeading(rows, event, isFirst) {
    let day;
    let isRemark = false;
    for (const [index, row] of rows.entries()) {
        const heading = headingOf(row);
        const named = heading.isHeading ? dayOfNames(heading.names, event) : undefined;
        const isAboutEvent = isFirst && index < rows.length - HEADING_ROWS && (heading.others > 0 || named === 'other');
        if (TODAY.test(row)) {
            day = 'event';
        } else if (named !== undefined && !isAboutEvent) {
            day = named;
            isRemark = named === 'other' && heading.others > 0;
        } else if (!isFirst && heading.isUnclear) {
            day ??= 'unclear';
        } else if (isFirst && isRemark && LIST.test(row)) {
            // `Jan 9: House night` above `Line-up` is another event.
            day = undefined;
        }
    }
    return day;
}

/**
 * The numbers of `Day 2` and `Second night` where they have no date with them.
 *
 * @param {string[]} rows
 * @returns {number[]}
 */
export const numbersOfDays = (rows) =>
    rows
        .map(headingOf)
        .filter(({ isHeading }) => isHeading)
        .map(({ names }) => names)
        .filter((names) => names.every(({ isCounted }) => isCounted))
        .map(([{ matches }]) => numberOf(matches[0][1] ?? ''))
        .filter(Boolean);

/**
 * @param {string} [title] Of an event
 * @returns {number | undefined} The 2 of `Harbour Festival - Day 2`
 */
export function numberInTitle(title = '') {
    const numbers = [...title.matchAll(NUMBERED), ...title.matchAll(ORDINAL)].map(([, name]) => numberOf(name ?? ''));
    return numbers.length === 1 ? numbers[0] || undefined : undefined;
}

/** Whether a line is no more than a stage's name, such as `Second stage`, `Room 2` or `Stage: Techno`. */
export const isStageNamed = (rows) =>
    rows.some((row) => {
        const words = wordsOf(row);
        return words.length <= MAX_STAGE_WORDS && words.some((word) => STAGE_WORD.test(word));
    });
