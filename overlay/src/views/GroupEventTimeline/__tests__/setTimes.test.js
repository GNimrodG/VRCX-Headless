import { describe, expect, it } from 'vitest';

import { parseSetTimes } from '../setTimes';

const at = (iso) => Date.parse(iso);
const span = (from, to) => ({ startMs: at(from), endMs: at(to) });
// 23:30 to 06:00 in Central Europe, in winter.
const NIGHT = span('2026-12-26T22:30Z', '2026-12-27T05:00Z');
const short = (sets) => sets.map((set) => [new Date(set.startMs).toISOString().slice(0, 16), set.name, set.note]);
const names = (text, when = NIGHT) => parseSetTimes(text, when).map(({ name }) => name);

describe('reading set times from a description', () => {
    it('reads a time, a name and a genre a line, over midnight', () => {
        const sets = parseSetTimes(
            [
                'Our monthly night out',
                '',
                '6:00PM EST - _fixture - Jersey/140',
                '7:00PM EST -  W A V E S   -   Downtempo ',
                '10:30PM EST - Half-Moon - Bass / top 40 - live'
            ].join('\n'),
            NIGHT
        );
        expect(short(sets)).toEqual([
            ['2026-12-26T23:00', '_fixture', 'Jersey/140'],
            ['2026-12-27T00:00', 'W A V E S', 'Downtempo'],
            ['2026-12-27T03:30', 'Half-Moon', 'Bass / top 40 - live']
        ]);
        // Each until the next one, the last until the event ends.
        expect(sets.map(({ endMs }) => endMs)).toEqual([sets[1].startMs, sets[2].startMs, NIGHT.endMs]);
    });

    it('reads one moment given in several zones', () => {
        const text =
            '23:30 CET / 22:30 UTC / 17:30 EST - One\n01:00 CET (00:00 UTC) | 7PM EST - Two\n02:00 CET – Three';
        expect(short(parseSetTimes(text, NIGHT))).toEqual([
            ['2026-12-26T22:30', 'One', ''],
            ['2026-12-27T00:00', 'Two', ''],
            ['2026-12-27T01:00', 'Three', '']
        ]);
    });

    it('takes the winter name of a zone for its clock in summer', () => {
        const summer = span('2026-07-04T18:00Z', '2026-07-04T23:00Z');
        const text = '8:00 PM CET One\n9:00 PM CEST Two\n4PM EST/EDT Three\n21:00 UTC Four\n19:00 UTC-3 Five';
        expect(short(parseSetTimes(text, summer))).toEqual([
            ['2026-07-04T18:00', 'One', ''],
            ['2026-07-04T19:00', 'Two', ''],
            ['2026-07-04T20:00', 'Three', ''],
            ['2026-07-04T21:00', 'Four', ''],
            ['2026-07-04T22:00', 'Five', '']
        ]);
    });

    it('reads when a set ends, bullets and Discord times', () => {
        const start = NIGHT.startMs / 1000;
        const sets = parseSetTimes(
            `• 23:30 - 00:15 CET: One\n🎧 1am-2am CET Two\n<t:${start + 3 * 3600}:t> Three`,
            NIGHT
        );
        expect(sets.map(({ startMs, endMs, name }) => [name, (endMs - startMs) / 60_000])).toEqual([
            ['One', 45],
            ['Two', 60],
            ['Three', 210]
        ]);
    });

    it('takes a zone named once for every line, and none when several are named', () => {
        expect(short(parseSetTimes('Set times (EST)\n18:00 One\n19:00 Two', NIGHT))[0][0]).toBe('2026-12-26T23:00');
        expect(names('EST or CET?\n18:00 One\n19:00 Two')).toEqual([]);
        expect(names('EST-PST\n18:00 One\n19:00 Two')).toEqual([]);
        // Languages, not Pacific Time.
        expect(names('BR/PT, PT-BR, PT\n18:00 One\n19:00 Two')).toEqual([]);
        expect(names('23:30 One\n00:30 Two')).toEqual([]);
    });

    it.each([
        ['UTC+00:30', '2026-12-26T22:30'],
        ['UTC-00:30', '2026-12-26T23:30'],
        ['UTC-3:30', '2026-12-27T02:30']
    ])('reads the minutes of %s', (zone, first) => {
        const evening = span('2026-12-26T22:00Z', '2026-12-27T05:00Z');
        const sets = parseSetTimes(`23:00 ${zone} One\n23:30 ${zone} Two`, evening);
        expect(short(sets)[0]).toEqual([first, 'One', '']);
    });

    describe('an offset from UTC', () => {
        const evening = span('2026-12-26T18:00Z', '2026-12-27T06:00Z');
        const starts = (text) =>
            short(parseSetTimes(text, evening)).map(([start, name]) => `${start.slice(11)} ${name}`);

        it.each([
            'UTC+2',
            '(UTC +2)',
            'GMT+02:00',
            'UTC+0200',
            'All times UTC + 2',
            'EET (UTC+2)',
            'UTC+2 / EET',
            'All times UTC+2:',
            '(UTC+2h)'
        ])('is taken for every line when it is named once, as %s', (heading) => {
            expect(starts(`${heading}\n22:00 One\n23:00 Two`)).toEqual(['20:00 One', '21:00 Two']);
        });

        it.each([
            'UTC-5:',
            'All times are UTC -5.',
            'UTC-05:00:',
            'GMT -5:00',
            'UTC–5',
            'Times in UTC - 5',
            '(UTC−5h)'
        ])('is not read as UTC behind it, as %s', (heading) => {
            expect(starts(`${heading}\n20:00 One\n21:00 Two`)).toEqual(['01:00 One', '02:00 Two']);
        });

        it('is none where the dash is of a sentence', () => {
            expect(starts('20:00 One\n21:00 Two\nUTC - 5 DJs')).toEqual(['20:00 One', '21:00 Two']);
        });

        it('is taken for the lines without one when others have it', () => {
            expect(starts('22:00 UTC+2 One\n23:00 Two\n00:00 UTC+2 Three')).toEqual([
                '20:00 One',
                '21:00 Two',
                '22:00 Three'
            ]);
            expect(starts('22:00 UTC+2 One\n23:00 Two\n00:00 UTC+3 Three')).toEqual(['20:00 One', '21:00 Three']);
        });

        it.each([
            ['UTC +2', '20:00'],
            ['UTC + 2', '20:00'],
            ['utc+2', '20:00'],
            ['UTC -2', '00:00'],
            ['UTC−2', '00:00'],
            ['UTC+5:30', '16:30'],
            ['UTC+5.5', '16:30'],
            ['UTC-1.50', '23:30']
        ])('is read after a time, as %s', (zone, first) => {
            const day = span('2026-12-26T12:00Z', '2026-12-27T06:00Z');
            const sets = parseSetTimes(`22:00 ${zone} One\n22:30 ${zone} Two`, day);
            expect(short(sets)[0]).toEqual([expect.stringContaining(`T${first}`), 'One', '']);
        });

        it('is not what a dash between two times or before a name is', () => {
            expect(starts('20:00 UTC-21:00 UTC One\n21:00 UTC - 22:00 UTC Two')).toEqual(['20:00 One', '21:00 Two']);
            expect(starts('8PM UTC-9PM UTC One\n09:00PM UTC-10:00PM UTC Two')).toEqual(['20:00 One', '21:00 Two']);
            expect(starts('20:00 UTC - 2 Fixtures\n21:00 UTC - 3 Fixtures')).toEqual([
                '20:00 2 Fixtures',
                '21:00 3 Fixtures'
            ]);
        });

        it('that does not exist is not UTC', () => {
            expect(starts('20:00 UTC+99 One\n21:00 UTC+99 Two')).toEqual([]);
            expect(starts('Times in UTC+99\n20:00 One\n21:00 Two')).toEqual([]);
        });
    });

    it('takes a second name of a zone for no part of the DJ’s, and two zones for neither', () => {
        expect(names('6PM EST (UTC-5) One\n7PM EST (EDT) - Two\n8:00 PM [EST] Three')).toEqual(['One', 'Two', 'Three']);
        expect(names('6PM EST/PST One\n7PM EST/PST Two')).toEqual([]);
        expect(short(parseSetTimes('4:30AM IST (UTC+5:30) One\n5:30AM IST (UTC+5:30) Two', NIGHT))[0]).toEqual([
            '2026-12-26T23:00',
            'One',
            ''
        ]);
    });

    it('reads small letters after a time, short spans and numbered lines', () => {
        expect(names('6pm est - One\n7pm est - Two')).toEqual(['One', 'Two']);
        const sets = parseSetTimes('1. 6-7PM EST One\n2. 7-8:30PM EST Two\n3) 11PM-12AM EST Three', NIGHT);
        expect(sets.map(({ startMs, endMs, name }) => [name, (endMs - startMs) / 60_000])).toEqual([
            ['One', 60],
            ['Two', 90],
            ['Three', 60]
        ]);
    });

    it('leaves out a time in a zone it does not know, and does not take another for it', () => {
        const evening = span('2026-12-26T12:00Z', '2026-12-27T04:00Z');
        const known = '7:00PM EST B\n8:00PM EST C';
        for (const line of ['6:00PM IST A', '6:00PM IST - A', '6:00-6:30PM (AKST) A', '6PM IST/HST A']) {
            expect(names(`${line}\n${known}`, evening)).toEqual(['B', 'C']);
        }
        expect(names('Times in IST, EST viewers welcome\n6:00PM A\n7:00PM B', evening)).toEqual([]);
        // Given in one that is known too, it is read.
        expect(names(`6:00PM EST / 4:30AM IST - A\n${known}`, evening)).toEqual(['A', 'B', 'C']);
    });

    it('lets a set go on until the next one when its end is in a zone it does not know', () => {
        const evening = span('2026-12-26T17:00Z', '2026-12-26T23:00Z');
        const sets = parseSetTimes('18:00 UTC - 19:00 IST A\n20:00 UTC B', evening);
        expect(short(sets).map(([start, name]) => [start.slice(11), name])).toEqual([
            ['18:00', 'A'],
            ['20:00', 'B']
        ]);
        expect(sets[0].endMs).toBe(sets[1].startMs);
        // An end without any zone, after a start that needs none.
        const discord = evening.startMs / 1000;
        const [first, second] = parseSetTimes(`<t:${discord}> - 17:30 A\n<t:${discord + 7200}> B`, evening);
        expect(first.endMs).toBe(second.startMs);
    });

    it('gives both ends of a span the AM or PM that only one has', () => {
        const day = span('2026-12-26T14:00Z', '2026-12-27T14:00Z');
        const times = (text) =>
            parseSetTimes(text, day).map(({ startMs, endMs }) =>
                [startMs, endMs].map((ms) => new Date(ms).toISOString().slice(11, 16)).join('-')
            );
        expect(times('10:00-11:00PM UTC A\n11:00-12:00AM UTC B\n12:00-1:00AM UTC C')).toEqual([
            '22:00-23:00',
            '23:00-00:00',
            '00:00-01:00'
        ]);
        expect(times('3PM-4:30 UTC A\n11:00PM-12:30 UTC B')).toEqual(['15:00-16:30', '23:00-00:30']);
        expect(times('20:00-9:00PM UTC A\n11:00-1:00PM UTC B')).toEqual(['20:00-21:00', '11:00-13:00']);
    });

    it('takes WEST for a zone only after a time', () => {
        expect(names('Instance: US WEST\n23:30 One\n00:30 Two')).toEqual([]);
        expect(names('Times in EST, instance US WEST\n6:00PM One\n7:00PM Two')).toEqual(['One', 'Two']);
        const summer = span('2026-07-04T18:00Z', '2026-07-04T23:00Z');
        expect(short(parseSetTimes('20:00 WEST One\n21:00 Two', summer))).toEqual([
            ['2026-07-04T19:00', 'One', ''],
            ['2026-07-04T20:00', 'Two', '']
        ]);
    });

    it('takes a time with a dot only with a zone or AM or PM of its own', () => {
        const dates = 'Doors 23:30 CET\nNext dates:\n01.12 - House\n02.12 - Techno\n03.12 - Trance';
        expect(names(dates)).toEqual([]);
        expect(names('23.30 CET One\n00.30 - 01.30 CET Two\n7.30pm EST Three')).toEqual(['One', 'Two', 'Three']);
    });

    describe('in an event of several days', () => {
        const DAYS = span('2026-12-26T18:00Z', '2026-12-28T06:00Z');
        const days = (text) => short(parseSetTimes(text, DAYS)).map(([start, name]) => `${name} ${start.slice(8)}`);

        it('starts again for another stage', () => {
            expect(days('Main\n20:00 UTC A\n22:00 UTC B\n\nSecond\n21:00 UTC C\n23:00 UTC D')).toEqual([
                'A 26T20:00',
                'C 26T21:00',
                'B 26T22:00',
                'D 26T23:00'
            ]);
        });

        it('goes on for the next day, with or without a heading that says so', () => {
            const two = ['A 26T20:00', 'B 26T22:00', 'C 27T20:00', 'D 27T22:00'];
            for (const heading of ['', 'Day 2', 'Sunday', '27 December', 'Dec 27th', '27.12.']) {
                expect(days(`20:00 UTC A\n22:00 UTC B\n${heading}\n20:00 UTC C\n22:00 UTC D`)).toEqual(two);
            }
        });

        it('does not start again after a remark about a set', () => {
            const text = '20:00 UTC A\nlive\n01:00 UTC B\nvinyl only\n20:00 UTC C\nall night\n01:00 UTC D';
            expect(days(text)).toEqual(['A 26T20:00', 'B 27T01:00', 'C 27T20:00', 'D 28T01:00']);
        });
    });

    it('takes a remark for no other stage once a list is past its first day', () => {
        const long = span('2026-12-26T18:00Z', '2026-12-28T06:00Z');
        const starts = (text) => short(parseSetTimes(text, long)).map(([start, name]) => `${name} ${start.slice(8)}`);
        const days = '20:00 UTC A\n22:00 UTC B\n01:00 UTC C\n20:00 UTC D\n22:00 UTC E';
        const inOrder = ['A 26T20:00', 'B 26T22:00', 'C 27T01:00', 'D 27T20:00', 'E 27T22:00'];
        expect(starts(`${days}\nvinyl only\n01:00 UTC F\n03:00 UTC G`)).toEqual([
            ...inOrder,
            'F 28T01:00',
            'G 28T03:00'
        ]);
        expect(starts(`${days}\nlive\n23:00 UTC F\nvinyl only\n01:00 UTC G\n03:00 UTC H`).slice(5)).toEqual([
            'F 27T23:00',
            'G 28T01:00',
            'H 28T03:00'
        ]);
        // A stage after two days with a heading each does start again.
        const twoDays = '20:00 UTC A\n22:00 UTC B\nDay 2\n20:00 UTC C\n22:00 UTC D';
        expect(starts(`${twoDays}\nSecond stage\n19:00 UTC E\n21:00 UTC F`).slice(0, 4)).toEqual([
            'E 26T19:00',
            'A 26T20:00',
            'F 26T21:00',
            'B 26T22:00'
        ]);
    });

    it('starts again for a named stage after a list of more than a day', () => {
        const long = span('2026-12-26T18:00Z', '2026-12-28T23:00Z');
        const first = 'Main stage\n20:00 UTC A\n22:00 UTC B\n01:00 UTC C\n20:00 UTC D\n22:00 UTC E';
        const startsOfNext = (heading) =>
            short(parseSetTimes(`${first}\n${heading}\n19:00 UTC F\n21:00 UTC G`, long))
                .filter(([, name]) => 'FG'.includes(name))
                .map(([start]) => start.slice(8));
        for (const heading of ['Second stage', '**ROOM 2**', 'Stage: Techno', 'Doors stay open all night\nFloor B']) {
            expect(startsOfNext(heading), heading).toEqual(['26T19:00', '26T21:00']);
        }
        for (const heading of ['vinyl only', 'Back in the big room again', 'live on stage with a band', 'Day 3']) {
            expect(startsOfNext(heading), heading).toEqual(['28T19:00', '28T21:00']);
        }
    });

    it('takes a word or a year for no zone', () => {
        expect(names('The Den, EST. 2021\n23:30 One\n00:30 Two')).toEqual([]);
        expect(names('WET & WILD\n23:30 One\n00:30 Two')).toEqual([]);
        expect(names('Est. 2021, all times CET\n23:30 One\n00:30 Two')).toEqual(['One', 'Two']);
        const evening = span('2026-12-26T22:00Z', '2026-12-27T08:00Z');
        const coasts = '5pm west coast / 8pm east coast - One\n6PM West Coast - Two';
        expect(short(parseSetTimes(coasts, evening))).toEqual([
            ['2026-12-27T01:00', 'One', ''],
            ['2026-12-27T02:00', 'Two', '']
        ]);
    });

    it('takes a date before a time, how long a set is and a weekly schedule for no set', () => {
        expect(names('19.12 - 23:30 CET Techno Night\n20.12 - 23:30 CET Trance Night')).toEqual([]);
        expect(names('19.12 23:30 CET Techno Night\n20.12 00:30 CET Trance Night')).toEqual([]);
        expect(names('Times in CET\n23:30 One\n1h30 of techno\n02:00 Two')).toEqual(['One', 'Two']);
        expect(names('6PM EST Fridays - Club night\n7PM EST every Saturday - Quiz')).toEqual([]);
    });

    it('reads a time without AM or PM by the ones around it, when others have it', () => {
        const day = span('2026-12-26T23:00Z', '2026-12-27T23:00Z');
        const text = '6:00 PM EST A\n7:00 EST B\n11:00 EST C\n12:00 AM EST D\n1:00 EST E';
        expect(short(parseSetTimes(text, day)).map(([start]) => start.slice(8))).toEqual([
            '26T23:00',
            '27T00:00',
            '27T04:00',
            '27T05:00',
            '27T06:00'
        ]);
    });

    it('keeps the end that a line says while another stage goes on', () => {
        const text = 'Main stage\n23:00-01:00 UTC A\nSecond stage\n23:00-02:00 UTC B\n00:00-03:00 UTC C';
        expect(
            parseSetTimes(text, NIGHT).map(({ name, startMs, endMs }) => [name, (endMs - startMs) / 60_000])
        ).toEqual([
            ['A & B', 180],
            ['C', 180]
        ]);
    });

    it('leaves out what stands between the time and the name', () => {
        const text = [
            '6-7PM EST / 3-4PM PST - One',
            '7PM EST • 4PM PST • Two',
            '8PM EST (CET 2AM) - Three',
            '20:59hrs EST Four',
            '9PM EST time - Five',
            '10PM until 11PM EST → Six',
            '11PM-11:30 EST, Seven'
        ];
        expect(names(text.join('\n'))).toEqual(['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven']);
    });

    it('leaves out the sets of another night', () => {
        const friday = span('2026-12-26T01:00Z', '2026-12-26T06:00Z');
        const both = 'Friday Dec 25\n8PM EST A\n10PM EST B\nSaturday Dec 26\n8PM EST C\nvinyl only\n9PM EST D';
        expect(names(both, friday)).toEqual(['A', 'B']);
        expect(names('Coming up:\nJan 2\n8PM EST House\nJan 9\n9PM EST Techno', friday)).toEqual([]);
        // This may be the event's own name, and after midnight it is still that night.
        expect(names('Night 2\n8PM EST A\n9PM EST B', friday)).toEqual(['A', 'B']);
        expect(names('Friday\n10PM EST A\n12AM EST B\nSaturday\n12:30 AM EST C', friday)).toEqual(['A', 'B', 'C']);
    });

    it('shows a day of several events only where it is said which one this is', () => {
        const friday = span('2026-12-26T01:00Z', '2026-12-26T06:00Z');
        const text = 'Day 1\n8PM EST A\n10PM EST B\nDay 2\n8PM EST C\n10PM EST D';
        const namesOf = (title) => parseSetTimes(text, friday, title).map(({ name }) => name);
        expect(namesOf('Harbour Festival')).toEqual([]);
        expect(namesOf('Harbour Festival - Day 1')).toEqual(['A', 'B']);
        expect(namesOf('Harbour Festival - Day 2')).toEqual(['C', 'D']);
    });

    it('reads a heading with more than the day in it, and with lines below it', () => {
        const friday = span('2026-12-26T01:00Z', '2026-12-26T06:00Z');
        const weekend = span('2026-12-26T01:00Z', '2026-12-28T06:00Z');
        const lists = [
            ['Friday Set Times (EST)', '8PM A', 'Saturday Set Times (EST)', '8PM B'],
            [
                'Friday, December 25th, 2026 - Main Stage',
                '8PM EST A',
                'Saturday, December 26th, 2026 - Main Stage',
                '8PM EST B'
            ],
            [
                'FRIDAY',
                'Neon',
                'Host: Foxy',
                'World: The Den',
                '8PM EST A',
                'SATURDAY',
                'Space',
                'Host: Wolfy',
                'World: The Moon',
                '8PM EST B'
            ]
        ];
        for (const lines of lists) {
            expect(short(parseSetTimes(lines.join('\n'), weekend))).toEqual([
                ['2026-12-26T01:00', 'A', ''],
                ['2026-12-27T01:00', 'B', '']
            ]);
            expect(names(lines.join('\n').replace('8PM', '9PM EST A0\n8PM'), friday)).not.toContain('B');
        }
    });

    it.each([
        ['Fri, Dec 25', 'Sat, Dec 26'],
        ['Main Stage - Friday', 'Main Stage - Saturday'],
        ['Main Stage (Friday)', 'Main Stage (Saturday)'],
        ['Day One', 'Day Two'],
        ['1st Night', '2nd Night'],
        ['Lineup for Friday', 'Lineup for Saturday'],
        ['Fri - Main Stage', 'Sat - Main Stage'],
        ['Friday Night @ The Den', 'Saturday Night @ The Den'],
        ['Friday (Dec 25) - Opening Night Party', 'Saturday (Dec 26) - Closing Night Party'],
        ['25/26 December', '26/27 December'],
        ['Dec 25-26', 'Dec 26-27'],
        // Not read as a heading, but it does say that this is not the day before.
        ['Opening', 'And then we meet again on Saturday in the big hall']
    ])('keeps the days under %s and %s apart', (first, second) => {
        const text = `${first}\n8PM EST A\n10PM EST B\n${second}\n8PM EST C\n10PM EST D`;
        const weekend = span('2026-12-26T01:00Z', '2026-12-28T06:00Z');
        expect(short(parseSetTimes(text, weekend)).map(([start, name]) => `${name} ${start.slice(8)}`)).toEqual([
            'A 26T01:00',
            'B 26T03:00',
            'C 27T01:00',
            'D 27T03:00'
        ]);
        const friday = span('2026-12-26T01:00Z', '2026-12-26T06:00Z');
        expect(parseSetTimes(text, friday, 'Winter Fest - Day 1').map(({ name }) => name)).toEqual(['A', 'B']);
    });

    it.each([
        'Dec 26/27',
        'December 26-27',
        '26/27 December',
        '26-27 Dec 2026',
        'Saturday 26/27 December',
        'December 25-27'
    ])('reads a night on two dates, as %s', (heading) => {
        const club = span('2026-12-26T21:00Z', '2026-12-27T04:00Z');
        expect(names(`${heading}\n22:00 CET A\n00:00 CET B`, club)).toEqual(['A', 'B']);
    });

    it('takes 7/4 for a date in an event on that day', () => {
        const weekend = span('2026-07-04T00:00Z', '2026-07-06T04:00Z');
        const found = parseSetTimes('7/3\n8PM EST A\n7/4\n8PM EST B', weekend);
        expect(short(found).map(([start]) => start)).toEqual(['2026-07-04T00:00', '2026-07-05T00:00']);
    });

    it('starts each stage of a day over, also after midnight', () => {
        const day = (name) => `${name}\nRoom 1\n22:00 UTC A\n00:00 UTC B\nRoom 2\n22:00 UTC C\n01:00 UTC D`;
        const weekend = span('2026-12-25T22:00Z', '2026-12-27T03:00Z');
        expect(
            short(parseSetTimes(`${day('Friday')}\n${day('Saturday')}`, weekend)).map(([start, name]) => [
                start.slice(8),
                name
            ])
        ).toEqual([
            ['25T22:00', 'A & C'],
            ['26T00:00', 'B'],
            ['26T01:00', 'D'],
            ['26T22:00', 'A & C'],
            ['27T00:00', 'B'],
            ['27T01:00', 'D']
        ]);
    });

    it('leaves out what comes after midnight on another night too', () => {
        const friday = span('2026-12-25T22:00Z', '2026-12-26T02:00Z');
        const text = 'Friday\n22:00 UTC A\n00:00 UTC B\nSaturday\n22:00 UTC C\n00:00 UTC D';
        expect(names(text, friday)).toEqual(['A', 'B']);
    });

    it('takes the day in the other zone where it is one of the event only there', () => {
        const evening = span('2026-12-26T23:00Z', '2026-12-27T04:00Z');
        const text = 'Sunday, 27 December\n6PM EST / 00:00 CET - A\n7PM EST / 01:00 CET - B';
        expect(names(text, evening)).toEqual(['A', 'B']);
        const night = span('2026-12-27T01:00Z', '2026-12-27T06:00Z');
        expect(names('Sunday 27 Dec (GMT)\n8PM EST / 1AM GMT - A\n9PM EST / 2AM GMT - B', night)).toEqual(['A', 'B']);
        const friday = span('2026-12-26T01:00Z', '2026-12-26T04:00Z');
        const two = 'Friday\n8PM EST / 01:00 UTC A\n9PM EST / 02:00 UTC B\nSaturday\n8PM EST / 01:00 UTC C';
        expect(names(two, friday)).toEqual(['A', 'B']);
    });

    it.each([
        ['another event', 'Jan 2: Techno\nJan 9: House\n\nTonight'],
        ['another event above the line-up', 'Jan 9: House\nLine-up'],
        ['a beat', 'Main Room\n4/4'],
        ['a word like a day', 'Sunny\nMonkey']
    ])('is not misled by %s', (_what, heading) => {
        const friday = span('2026-12-26T01:00Z', '2026-12-26T06:00Z');
        expect(names(`${heading}\n8PM EST A\n9PM EST B`, friday)).toEqual(['A', 'B']);
    });

    it.each([
        '20:00 UTC - 02:00 UTC',
        '8PM GMT - 2AM GMT',
        '8PM GMT-2AM GMT',
        '20:00 UTC - 02:00',
        '20:00 UTC - 5 hours of music',
        '8PM GMT - 18+ only',
        '20:00 GMT - 100 slots',
        'in UTC - 24h format',
        '8PM UTC - 26/12'
    ])('takes UTC from when the doors open, as %s', (doors) => {
        expect(names(`Doors ${doors}\n23:30 One\n00:30 Two`)).toEqual(['One', 'Two']);
    });

    it.each([
        'UTC-10:00',
        'UTC-11:00',
        'UTC-12:00',
        'UTC -10:00',
        'UTC–10:00',
        'GMT−10:00',
        '(UTC-10:00)',
        'UTC-9:30',
        'UTC-9:00'
    ])('reads the offset behind each time, not when a set ends, as %s', (zone) => {
        const [, hours, minutes] = /(\d+):(\d+)/.exec(zone);
        const startMs = Date.UTC(2026, 11, 26, 20 + Number(hours), Number(minutes));
        const long = span('2026-12-26T18:00Z', '2026-12-27T12:00Z');
        expect(parseSetTimes(`20:00 ${zone} A\n21:00 ${zone} B`, long).map((set) => set.startMs)).toEqual([
            startMs,
            startMs + 60 * 60_000
        ]);
    });

    it.each(['Line-up (PT)', 'Schedule: PT', 'Times in PT'])('finds the short name of a zone, as %s', (heading) => {
        const night = span('2026-12-22T05:00Z', '2026-12-22T09:00Z');
        expect(names(`${heading}\n9:00 PM | One\n10:00 PM | Two`, night)).toEqual(['One', 'Two']);
    });

    it('reads times in two offsets, whatever the hours are', () => {
        const night = span('2026-12-26T21:00Z', '2026-12-27T01:00Z');
        const text = '5PM UTC-5:00 / 4PM UTC-6:00 A\n6PM UTC-5:00 / 5PM UTC-6:00 B';
        expect(short(parseSetTimes(text, night)).map(([start]) => start.slice(8))).toEqual(['26T22:00', '26T23:00']);
    });

    it('reads when a set ends behind UTC where that is no offset', () => {
        const day = span('2026-12-26T07:00Z', '2026-12-26T23:00Z');
        const ends = (text) => parseSetTimes(text, day).map(({ endMs }) => new Date(endMs).toISOString().slice(11, 16));
        expect(ends('20:00 UTC-21:00 A\n21:00 UTC-22:00 B')).toEqual(['21:00', '22:00']);
        expect(ends('8PM UTC-9PM A\n9PM UTC-10PM B')).toEqual(['21:00', '22:00']);
        expect(ends('8:00 UTC-9:00 UTC A\n9:00 UTC-10:00 UTC B')).toEqual(['09:00', '10:00']);
    });

    it('reads an offset like an end time where it stands behind each time', () => {
        const night = span('2026-12-27T03:00Z', '2026-12-27T09:00Z');
        const text = ['23:00', '01:00', '02:00', '03:00'].map((time, i) => `${time} UTC-5:00 Set ${i}`).join('\n');
        expect(names(text, night)).toEqual(['Set 0', 'Set 1', 'Set 2', 'Set 3']);
    });

    describe('under the headings of a long event', () => {
        it('counts each day, but not a morning after the last night', () => {
            const text = ['Day 1', '8PM EST A', 'Day 2', '8PM EST B', 'Day 3', '2PM EST C', '4PM EST D'].join('\n');
            const found = parseSetTimes(text, span('2026-12-26T01:00Z', '2026-12-27T23:00Z'));
            expect(short(found).map(([start]) => start.slice(8))).toEqual([
                '26T01:00',
                '27T01:00',
                '27T19:00',
                '27T21:00'
            ]);
            const lastDay = 'Day 1\n8PM EST A\nLast day\n8PM EST B';
            const both = parseSetTimes(lastDay, span('2026-12-26T01:00Z', '2026-12-27T06:00Z'));
            expect(short(both).map(([start]) => start.slice(8))).toEqual(['26T01:00', '27T01:00']);
        });

        // Saturday evening to Monday night.
        const WEEKEND = span('2026-12-26T18:00Z', '2026-12-28T23:00Z');
        const days = (rows, when = WEEKEND) =>
            Object.fromEntries(parseSetTimes(rows.join('\n'), when).map(({ startMs, name }) => [name, iso(startMs)]));
        const iso = (ms) => new Date(ms).toISOString().slice(8, 16);
        const early = ['18:00 UTC A', '19:00 UTC B'];

        it.each(['Day 2', 'Sunday', 'SUN', 'Sun 27', 'Sunday, 27 December 2026', '27.12.', '12/27', '2026-12-27'])(
            'puts later times under %s on that day',
            (heading) => {
                expect(days([...early, heading, '20:00 UTC C', '21:00 UTC D'])).toEqual({
                    A: '26T18:00',
                    B: '26T19:00',
                    C: '27T20:00',
                    D: '27T21:00'
                });
            }
        );

        it('takes the day where the first of two times is', () => {
            const text = ['Saturday', '8PM EST / 01:00 UTC A', 'Sunday', '8PM EST / 01:00 UTC B'];
            expect(days(text)).toEqual({ A: '27T01:00', B: '28T01:00' });
        });

        it('goes to the day that is named, not just the next', () => {
            expect(days([...early, 'Day 3', '20:00 UTC C'])).toMatchObject({ C: '28T20:00' });
            expect(days(['Monday', '20:00 UTC C', '21:00 UTC D'])).toEqual({ C: '28T20:00', D: '28T21:00' });
            expect(days([...early, 'Next day', '20:00 UTC C'])).toMatchObject({ C: '27T20:00' });
        });

        it('takes a sentence about a day, or two days, for no heading', () => {
            for (const row of [
                'Our Sunday event is on too',
                'Saturday & Sunday',
                '24/7 open',
                'Sat with us',
                'Sunday: afterparty in the lounge'
            ]) {
                expect(days([row, ...early])).toEqual({ A: '26T18:00', B: '26T19:00' });
            }
        });

        it('keeps stages inside their day', () => {
            const day = (names) =>
                ['Main', `20:00 UTC ${names[0]}`, `22:00 UTC ${names[1]}`].concat([
                    'Second',
                    `19:00 UTC ${names[2]}`,
                    `21:00 UTC ${names[3]}`
                ]);
            expect(days(['Day 1', ...day('ABCD'), 'Day 2', ...day('EFGH')])).toEqual({
                A: '26T20:00',
                B: '26T22:00',
                C: '26T19:00',
                D: '26T21:00',
                E: '27T20:00',
                F: '27T22:00',
                G: '27T19:00',
                H: '27T21:00'
            });
        });

        it('keeps days inside their stage', () => {
            const stage = (names) => ['Saturday', `20:00 UTC ${names[0]}`, 'Sunday', `20:00 UTC ${names[1]}`];
            expect(days(['Main stage', ...stage('AB'), 'Second stage', ...stage('CD')])).toEqual({
                'A & C': '26T20:00',
                'B & D': '27T20:00'
            });
        });

        it('leaves out a time that is not in the event on that day', () => {
            const text = [...early, 'Monday', '22:00 UTC C', '23:30 UTC D'];
            expect(days(text)).toEqual({ A: '26T18:00', B: '26T19:00', C: '28T22:00' });
        });

        it('starts with a set just before the event', () => {
            expect(days(['17:30 UTC A', '19:00 UTC B'])).toEqual({ A: '26T17:30', B: '26T19:00' });
        });

        it('goes on after midnight below a remark, in an event that starts at midnight', () => {
            const when = span('2026-12-26T00:00Z', '2026-12-28T00:00Z');
            expect(
                days(['20:00 UTC A', '22:00 UTC B', 'vinyl only', '01:00 UTC C', '03:00 UTC D'], when)
            ).toMatchObject({ B: '26T22:00', C: '27T01:00', D: '27T03:00' });
        });
    });

    describe('on the night daylight saving changes', () => {
        const starts = (text, from, to) => parseSetTimes(text, span(from, to)).map(({ startMs }) => iso(startMs));
        const iso = (ms) => new Date(ms).toISOString().slice(11, 16);

        it('takes the time that is in the event when the hour comes twice', () => {
            const text = '1:30 AM ET - One\n2:30 AM ET - Two';
            expect(starts(text, '2026-11-01T06:00Z', '2026-11-01T09:00Z')).toEqual(['06:30', '07:30']);
            expect(starts(text, '2026-11-01T05:00Z', '2026-11-01T09:00Z')).toEqual(['05:30', '07:30']);
        });

        it.each([
            ['06:00', ['06:30', '07:30']],
            ['05:00', ['05:30', '07:30']],
            // The first time the clock shows 1:30 is too early for this event, the second is not.
            ['07:00', ['06:30', '07:30']]
        ])('does so below the heading of a day too, from %s', (from, expected) => {
            const text = 'Sunday\n1:30 AM ET - One\n2:30 AM ET - Two';
            expect(starts(text, `2026-11-01T${from}Z`, '2026-11-01T09:00Z')).toEqual(expected);
        });

        it.each([
            ['ends before the hour comes again', '06:15', ['05:30', '05:45']],
            ['ends between two sets of the second time round', '06:40', ['05:30', '05:45']],
            ['has room for both the second time round', '07:15', ['06:30', '06:45']]
        ])('reads the whole list the same time round when the event %s', (_, to, expected) => {
            const text = '1:30 AM ET - One\n1:45 AM ET - Two';
            const setsIn = (list) => parseSetTimes(list, span('2026-11-01T05:45Z', `2026-11-01T${to}Z`));
            for (const list of [text, `Sunday\n${text}`]) {
                expect(setsIn(list).map(({ name }) => name)).toEqual(['One', 'Two']);
                expect(starts(list, '2026-11-01T05:45Z', `2026-11-01T${to}Z`)).toEqual(expected);
            }
        });

        it('does not tear apart a list that starts before the hour that comes twice', () => {
            const text = '12:45 AM ET - One\n1:05 AM ET - Two\n1:25 AM ET - Three';
            for (const list of [text, `Sunday\n${text}`]) {
                const all = ['04:45', '05:05', '05:25'];
                expect(starts(list, '2026-11-01T05:10Z', '2026-11-01T08:00Z')).toEqual(all);
            }
        });

        it('goes through the hour twice when the sets do, also from just before the event', () => {
            const text = '1:00 AM ET - One\n1:30 AM ET - Two\n1:00 AM ET - Three\n1:30 AM ET - Four';
            for (const list of [text, `Sunday\n${text}`]) {
                const all = ['05:00', '05:30', '06:00', '06:30'];
                expect(starts(list, '2026-11-01T05:15Z', '2026-11-01T08:00Z')).toEqual(all);
            }
        });

        it('goes through the hour twice when the sets do', () => {
            const text = '1:00 AM ET - One\n1:30 AM ET - Two\n1:00 AM ET - Three\n1:30 AM - 1:45 AM ET - Four';
            const sets = parseSetTimes(text, span('2026-11-01T05:00Z', '2026-11-01T08:00Z'));
            expect(sets.map(({ startMs }) => iso(startMs))).toEqual(['05:00', '05:30', '06:00', '06:30']);
            expect(iso(sets[3].endMs)).toBe('06:45');
        });

        it('still reads a time that is skipped', () => {
            const text = '2:30 AM ET - One\n4:00 AM ET - Two';
            expect(starts(text, '2027-03-14T06:00Z', '2027-03-14T10:00Z')).toEqual(['07:30', '08:00']);
        });
    });

    it('is quick with any text', () => {
        const start = performance.now();
        for (const text of [' ', '- ', '1:00 ', 'EST/', '1am-', '(']) {
            const line = `23:30 CET ${text.repeat(20_000)}x`;
            parseSetTimes(`${line}\n${line}\n${text.repeat(20_000)}`, NIGHT);
        }
        expect(performance.now() - start).toBeLessThan(2000);
    });

    it('joins sets at one time, and puts two stages in order', () => {
        expect(names('00:00 UTC One\n02:00 UTC Two\nStage 2\n00:00 UTC Three\n01:00 UTC Four')).toEqual([
            'One & Three',
            'Four',
            'Two'
        ]);
    });

    it('finds the day in an event longer than one', () => {
        const long = span('2026-12-24T00:55Z', '2026-12-25T01:00Z');
        expect(short(parseSetTimes('19:30 CET One\n00:00 CET Two\n01:00 CET Three', long))).toEqual([
            ['2026-12-24T18:30', 'One', ''],
            ['2026-12-24T23:00', 'Two', ''],
            ['2026-12-25T00:00', 'Three', '']
        ]);
    });

    it.each([
        ['no description', undefined],
        ['one time', 'Doors at 8\n23:30 CET start'],
        ['times of other days', 'every:\nThursday 7:30 pm EST/EDT\nFriday 7 pm EST\n7pm CET Sunday\n8pm CET Monday'],
        ['numbers', '1.000 members\n18+ only\n30min after the start\n2h long\n4 DJs\n99:99 CET what\n25:00 CET what'],
        ['times without a name', '23:30 CET\n00:30 CET -']
    ])('finds none in %s', (_, text) => {
        expect(parseSetTimes(text, NIGHT)).toEqual([]);
    });
});
