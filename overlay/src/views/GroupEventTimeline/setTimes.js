/**
 * Reads who plays when out of an event's description. VRChat has no field for it, so groups write it as lines such as
 * `6:00PM EST - DJ Name - Genre` or `19:30 CET / 18:30 UTC / 13:30 EST - DJ Name`. A line without a time zone is not
 * guessed at: a wrong time is worse than none, and the description still shows it.
 */
import {
    DAY,
    dayOf,
    definedOf,
    hasZone,
    isEarlierInDay,
    momentsOf,
    readingsIn,
    readLine,
    startOfDay,
    zoneOfText
} from './setClocks';
import { dayOfHeading, isStageNamed, numberInTitle, numbersOfDays } from './setHeadings';

/** A first set may be a little before the event itself. */
const EARLY_MS = 60 * 60_000;
/** One line with a time is a note about the event, not a line-up. */
const MIN_SETS = 2;
/** An event that ends before this is not said to be on that day. */
const MORNING = 8 * 60;

/** @typedef {import('./setClocks').Clock} Clock */
/** @typedef {{ startMs: number; endMs: number; name: string; note: string }} SetTime */

/** The lines with a time, in the runs that the other `rows` divide them into, each with what stands above it. */
function readSections(text) {
    const sections = [];
    const rows = [];
    let heading = [];
    for (const row of text.split(/\r?\n/).filter((line) => line.trim())) {
        const line = readLine(row);
        if (!line) {
            heading.push(row);
            rows.push(row);
        } else if (heading.length || !sections.length) {
            sections.push({ heading, lines: [line] });
            heading = [];
        } else {
            sections.at(-1).lines.push(line);
        }
    }
    return { sections, rows };
}

/** Finds the day of each set, which only its place in the list and the headings say. */
class LineUp {
    /**
     * @param {{ startMs: number; endMs: number }} span
     * @param {(clock: Clock) => Clock[]} readingsOf What a time may be
     * @param {{ mayMoveOn: boolean }} options Whether a set may take the second time round of an hour that comes twice
     */
    constructor({ startMs, endMs }, readingsOf, { mayMoveOn }) {
        this.readingsOf = readingsOf;
        this.mayMoveOn = mayMoveOn;
        this.hasMovedOn = false;
        /** How many sets are in the event, each after the one before it. */
        this.inOrder = 0;
        this.startMs = startMs;
        this.endMs = endMs;
        this.earliestMs = startMs - EARLY_MS;
        /** Where the list of another stage starts: the event, or the day that is divided into stages. */
        this.stageFromMs = this.earliestMs;
        this.previousMs = this.earliestMs;
        /** The first set of the stage or day that is being read. */
        this.firstMs = undefined;
        this.isDaySaid = false;
        /** Below the heading of a day that the event is not on. */
        this.isElsewhere = false;
        this.hasStages = false;
    }

    /**
     * @param {Clock} clock Its first time
     * @param {{ day: import('./setHeadings').HeadingDay; zone: import('./setClocks').Zone }} said By its heading
     * @param {{ isStage: boolean; mayBeOtherStage: boolean }} section
     */
    startSection(clock, { day, zone }, { isStage, mayBeOtherStage }) {
        if (day === 'unclear') {
            // It is not started over: the sets of another day are not to be mixed with these.
            this.isDaySaid = true;
            this.previousMs++;
            return;
        }
        if (day !== undefined) {
            this.isElsewhere = day === 'other';
        }
        if (this.isElsewhere) {
            return;
        }
        if (day !== undefined && day !== 'event') {
            this.isDaySaid = true;
            this.startDay(day, zone, isStage);
        } else if (this.firstMs !== undefined) {
            this.hasStages = true;
            if (isStage || (mayBeOtherStage && this.isStageLikely(clock) && this.isEarlier(clock))) {
                this.previousMs = this.stageFromMs;
                this.firstMs = undefined;
            }
        }
    }

    startDay(day, zone, isStage) {
        this.previousMs =
            day === 'next'
                ? Math.max(this.previousMs, startOfDay(zone, dayOf(zone, this.firstMs ?? this.earliestMs - DAY) + 1))
                : startOfDay(zone, day);
        // Stages inside a day are lists of that day; days inside a stage are not.
        this.stageFromMs = this.hasStages || isStage ? this.previousMs : this.earliestMs;
        this.firstMs = undefined;
    }

    /**
     * Whether an earlier time under a line that names no stage is one all the same. It is a remark in a list that has
     * gone through these hours before, or where the time comes a little later, after midnight.
     */
    isStageLikely(clock) {
        const next = this.momentsOf(clock).find((ms) => ms >= this.previousMs);
        const isMuchLater = next === undefined || next - this.previousMs >= DAY / 2;
        return this.previousMs - this.firstMs < DAY && isMuchLater;
    }

    isEarlier(clock) {
        return this.readingsOf(clock).some((reading) => isEarlierInDay(reading, this.previousMs));
    }

    momentsOf(clock) {
        return this.readingsOf(clock)
            .flatMap((reading) => momentsOf(reading, this.earliestMs, this.endMs))
            .sort((a, b) => a - b);
    }

    /**
     * The first set of a list is before the event only when its time is not soon after the start too, as in the hour
     * that comes twice. The sets after it follow it.
     */
    afterStart(ms, moments) {
        const again = moments.find((moment) => moment > ms);
        const isFirst = this.firstMs === undefined || this.previousMs < this.earliestMs;
        if (this.mayMoveOn && isFirst && ms < this.startMs && again >= this.earliestMs && again - ms < DAY / 2) {
            this.hasMovedOn = true;
            return again;
        }
        return ms;
    }

    /**
     * Below the heading of a day each set comes after the one before it, whether they are in the event or not: the
     * `00:00` after a `22:00` that is too late for the event is too late as well.
     */
    placeInDay(clock) {
        const toMs = Math.max(this.endMs, this.previousMs) + 2 * DAY;
        const later = this.readingsOf(clock)
            .flatMap((reading) => momentsOf(reading, this.previousMs, toMs))
            .sort((a, b) => a - b);
        let [ms] = later;
        // `Friday` may start with the `00:30` of that night.
        const nextMs = later.find((moment) => moment >= this.earliestMs);
        if (this.firstMs === undefined && nextMs < Math.min(this.endMs, this.previousMs + DAY + MORNING * 60_000)) {
            ms = nextMs;
        }
        ms = this.afterStart(ms, later);
        this.previousMs = ms;
        this.firstMs ??= ms;
        if (ms < this.earliestMs || ms >= this.endMs) {
            return undefined;
        }
        this.inOrder++;
        return ms;
    }

    /** @returns {number | undefined} When a set starts; nothing when it is not in the event */
    place(clock) {
        if (this.isDaySaid && !this.isElsewhere && !('ms' in clock)) {
            return this.placeInDay(clock);
        }
        const moments = this.isElsewhere ? [] : this.momentsOf(clock);
        const later = moments.filter((ms) => ms >= this.previousMs);
        let ms = this.afterStart(later[0], later);
        if (ms !== undefined) {
            this.inOrder++;
        }
        // Out of order it is still clear where a time comes only once, unless a heading says another day.
        if (ms === undefined && !this.isDaySaid && moments.at(-1) - moments[0] < DAY / 2) {
            ms = moments.find((moment) => moment >= this.startMs) ?? moments[0];
        }
        if (ms !== undefined) {
            this.previousMs = ms;
            this.firstMs ??= ms;
        }
        return ms;
    }
}

/** @returns {import('./setHeadings').EventDays} The days of an event in a zone */
function eventDaysIn(zone, { startMs, endMs }, title) {
    const [first, last] = [startMs, endMs - 1].map((ms) => dayOf(zone, ms));
    const isAtNight = (ms) => !isEarlierInDay({ minutes: MORNING, zone }, ms);
    const lastCounted = Math.max(first, isAtNight(endMs - 1) ? last - 1 : last);
    const number = first === lastCounted ? numberInTitle(title) : undefined;
    return { first, last, lastCounted, startsAtNight: isAtNight(startMs), number };
}

/**
 * The day that each section's heading names. Lines may give their times in several zones: the headings are in the first
 * one, unless only in another one a set below a heading is in the event.
 *
 * @returns {{ day: import('./setHeadings').HeadingDay; zone: import('./setClocks').Zone }[]}
 */
function daysOf(sections, span, title) {
    const zoneAt = ({ zones }, index) => zones[index] ?? zones[0];
    const readIn = (index) =>
        sections.map((section, at) => {
            const zone = zoneAt(section, index);
            const day = dayOfHeading(section.heading, eventDaysIn(zone, span, title), at === 0);
            const isIn =
                typeof day === 'number' && momentsOf(section.first.clock, startOfDay(zone, day), span.endMs).length > 0;
            return { zone, day, isIn: isIn || day === 'next' };
        });
    const all = Array.from({ length: Math.max(0, ...sections.map(({ zones }) => zones.length)) }, (_, i) => readIn(i));
    return all.find((days) => days.some(({ isIn }) => isIn)) ?? all[0] ?? [];
}

/** Whether a text for several events, a day each, does not say which of them this one is. */
function isDayUnsaid(sections, span, title) {
    const [zone] = sections[0]?.zones ?? [];
    if (zone === undefined) {
        return false;
    }
    const { first, lastCounted, number } = eventDaysIn(zone, span, title);
    const numbers = new Set(sections.flatMap(({ heading }) => numbersOfDays(heading)));
    return first === lastCounted && number === undefined && numbers.size > 1;
}

/** Adds a set, or a name to the one that starts then: another stage's, or who plays together on lines of their own. */
function addSet(sets, set) {
    const same = sets.find(({ startMs }) => startMs === set.startMs);
    if (!same) {
        sets.push(set);
        return;
    }
    same.name += ` & ${set.name}`;
    same.note = [same.note, set.note].filter(Boolean).join(' & ');
    same.saidEnd = same.saidEnd && set.saidEnd && Math.max(same.saidEnd, set.saidEnd);
}

/**
 * @param {string | undefined} description
 * @param {{ startMs: number; endMs: number }} span When the event is, which says what day a set is on
 * @param {string} [title] Of the event, which may say what day of several it is
 * @returns {SetTime[]} In order of time; empty when the description has no line-up. A set ends where the next starts,
 *   unless its line says when: then those of two stages may overlap
 */
export function parseSetTimes(description, span, title) {
    const { sections, rows } = readSections(description ?? '');
    const allLines = sections.flatMap(({ lines }) => lines);
    if (allLines.length < MIN_SETS) {
        return [];
    }
    const commonZone = zoneOfText(rows, allLines, span.startMs);
    const clockOf = (clock, zone) => ({ zone, ...definedOf(clock) });
    const readingsOf = readingsIn(allLines.map(({ start }) => clockOf(start, commonZone)));
    const readSection = ({ heading, lines }, index) => {
        const readable = lines
            .map((line) => ({ ...line, clock: clockOf(line.start, commonZone) }))
            .filter(({ clock }) => 'ms' in clock || hasZone(clock));
        const first = readable.find(({ clock }) => !('ms' in clock));
        const zones = first ? [...first.zones.filter((zone) => zone !== null), first.clock.zone] : [];
        const mayBeOtherStage = lines.length > 1 || sections[index - 1]?.lines.length > 1;
        return { heading, readable, first, zones, isStage: isStageNamed(heading), mayBeOtherStage };
    };
    const timed = sections.map((section, index) => readSection(section, index));
    const dated = timed.filter(({ first }) => first);
    if (isDayUnsaid(dated, span, title)) {
        return [];
    }
    const days = daysOf(dated, span, title);
    const readSets = (options) => {
        const lineUp = new LineUp(span, readingsOf, options);
        const sets = [];
        for (const section of timed) {
            const { readable, first } = section;
            if (first) {
                lineUp.startSection(first.clock, days[dated.indexOf(section)], section);
            }
            for (const { clock, end, name, note } of readable) {
                const startMs = lineUp.place(clock);
                if (startMs !== undefined) {
                    const ends = end ? readingsOf(clockOf(end, clock.zone)) : [];
                    const moments = ends.flatMap((reading) => momentsOf(reading, startMs + 1, startMs + DAY));
                    addSet(sets, { startMs, saidEnd: moments.length ? Math.min(...moments) : undefined, name, note });
                }
            }
        }
        return { lineUp, sets };
    };
    let { lineUp, sets } = readSets({ mayMoveOn: true });
    if (lineUp.hasMovedOn) {
        // The list as a whole is in the first time round of the hour when more of it fits there.
        const first = readSets({ mayMoveOn: false });
        if (first.lineUp.inOrder > lineUp.inOrder) {
            ({ sets } = first);
        }
    }
    if (sets.length < MIN_SETS) {
        return [];
    }
    sets.sort((a, b) => a.startMs - b.startMs);
    return sets.map(({ saidEnd, ...set }, index) => ({
        ...set,
        endMs: Math.min(saidEnd ?? sets[index + 1]?.startMs ?? span.endMs, span.endMs)
    }));
}

/**
 * The sets of an event. One description that cannot be read must not take the page with it.
 *
 * @param {any} event VRChat's calendar event
 * @param {{ startMs: number; endMs: number }} span
 * @returns {SetTime[]}
 */
export function setsOf(event, span) {
    try {
        return parseSetTimes(event.description, span, event.title);
    } catch (err) {
        console.error('Event timeline: could not read the set times of', event.id, err);
        return [];
    }
}
