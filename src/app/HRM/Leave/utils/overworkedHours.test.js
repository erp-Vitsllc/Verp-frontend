import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    buildOverworkedHourRows,
    overworkedHoursAmount,
    overworkedMinutesForRecord,
    scheduledDayMinutes,
} from './overworkedHours.js';

const OFFICE_WEEK = {
    monday: {
        isOffDay: false,
        startHour: '09',
        startMinute: '00',
        startMeridiem: 'AM',
        endHour: '06',
        endMinute: '00',
        endMeridiem: 'PM',
    },
    tuesday: {
        isOffDay: false,
        startHour: '09',
        startMinute: '00',
        startMeridiem: 'AM',
        endHour: '05',
        endMinute: '30',
        endMeridiem: 'PM',
    },
    wednesday: {
        isOffDay: false,
        startHour: '09',
        startMinute: '00',
        startMeridiem: 'AM',
        endHour: '06',
        endMinute: '00',
        endMeridiem: 'PM',
    },
    saturday: {
        isOffDay: true,
        startHour: '09',
        startMinute: '00',
        startMeridiem: 'AM',
        endHour: '06',
        endMinute: '00',
        endMeridiem: 'PM',
    },
    sunday: {
        isOffDay: true,
        startHour: '09',
        startMinute: '00',
        startMeridiem: 'AM',
        endHour: '06',
        endMinute: '00',
        endMeridiem: 'PM',
    },
};

describe('overworked hours', () => {
    it('counts site hours past 10 after worked time, including a half hour', () => {
        assert.equal(overworkedMinutesForRecord({
            date: '2026-12-01',
            timeIn: '07:00',
            timeOut: '19:00',
        }, { staffType: 'site' }), 120);

        assert.equal(overworkedMinutesForRecord({
            date: '2026-12-01',
            timeIn: '07:00',
            timeOut: '17:30',
        }, { staffType: 'site' }), 30);

        assert.equal(overworkedMinutesForRecord({
            date: '2026-12-01',
            timeIn: '07:00',
            timeOut: '17:00',
        }, { staffType: 'site' }), 0);
    });

    it('counts office hours past that day of the HR schedule, using worked time', () => {
        assert.equal(scheduledDayMinutes('2026-12-07', { staffType: 'office', scheduleWeek: OFFICE_WEEK }), 9 * 60);
        assert.equal(overworkedMinutesForRecord({
            date: '2026-12-07',
            timeIn: '09:00',
            timeOut: '19:10',
        }, { staffType: 'office', scheduleWeek: OFFICE_WEEK }), 70);

        assert.equal(overworkedMinutesForRecord({
            date: '2026-12-08',
            timeIn: '09:00',
            timeOut: '18:00',
        }, { staffType: 'office', scheduleWeek: OFFICE_WEEK }), 30);
    });

    it('does not treat a late arrival that leaves after checkout as extra scheduled time', () => {
        assert.equal(overworkedMinutesForRecord({
            date: '2026-12-07',
            timeIn: '09:14',
            timeOut: '18:06',
        }, { staffType: 'office', scheduleWeek: OFFICE_WEEK }), 0);

        assert.equal(overworkedMinutesForRecord({
            date: '2026-12-07',
            timeIn: '09:05',
            timeOut: '19:01',
        }, { staffType: 'office', scheduleWeek: OFFICE_WEEK }), 56);
    });

    it('uses 9 hours when the office schedule has no day length', () => {
        assert.equal(overworkedMinutesForRecord({
            date: '2026-12-07',
            timeIn: '09:00',
            timeOut: '19:10',
        }, { staffType: 'office' }), 70);
    });

    it('counts a next-day checkout from the hours actually worked', () => {
        assert.equal(overworkedMinutesForRecord({
            date: '2026-12-07',
            timeIn: '09:00',
            timeOut: '01:00',
            timeOutDate: '2026-12-08',
        }, { staffType: 'office', scheduleWeek: OFFICE_WEEK }), 7 * 60);
    });

    it('treats a week off as no scheduled hours', () => {
        assert.equal(scheduledDayMinutes('2026-12-06', { staffType: 'office', scheduleWeek: OFFICE_WEEK }), 0);
        assert.equal(overworkedMinutesForRecord({
            date: '2026-12-06',
            timeIn: '09:00',
            timeOut: '13:00',
        }, { staffType: 'office', scheduleWeek: OFFICE_WEEK }), 4 * 60);
    });

    it('subtracts hours already given as comp off from the worked time', () => {
        assert.equal(overworkedMinutesForRecord({
            date: '2026-12-07',
            timeIn: '09:00',
            timeOut: '21:00',
            flexibleOtApprovedHours: 3,
        }, {
            staffType: 'office',
            scheduleWeek: OFFICE_WEEK,
            uses: [{ date: '2026-12-10', hours: 2 }],
        }), 60);

        assert.equal(overworkedMinutesForRecord({
            date: '2026-12-07',
            timeIn: '07:00',
            timeOut: '19:00',
            flexibleOtNextDayDate: '2026-12-08',
            flexibleOtApprovedHours: 2,
        }, { staffType: 'site' }), 0);
    });

    it('adds every overworked day in the month and prices it at the hourly rate', () => {
        const rows = buildOverworkedHourRows([
            { date: '2026-12-07', timeIn: '09:00', timeOut: '19:10' },
            { date: '2026-12-08', timeIn: '09:00', timeOut: '17:00' },
            { date: '2026-12-09', timeIn: '09:00', timeOut: '18:30' },
            { date: '2026-11-30', timeIn: '09:00', timeOut: '20:00' },
        ], '2026-12', { staffType: 'office', scheduleWeek: OFFICE_WEEK, countTo: '2026-12-24' });

        assert.equal(rows.length, 2);
        assert.equal(rows.reduce((sum, row) => sum + row.overworkedMinutes, 0), 100);
        assert.equal(overworkedHoursAmount(100 / 60, 1000), 166.67);
    });
});
