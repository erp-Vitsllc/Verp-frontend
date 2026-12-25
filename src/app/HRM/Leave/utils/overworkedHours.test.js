import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    buildOverworkedHourRows,
    overworkedHoursAmount,
    overworkedMinutesForRecord,
    scheduledCheckoutMinutes,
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
};

describe('overworked hours', () => {
    it('counts site hours past 10, including a half hour', () => {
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

    it('counts office time from the HR checkout until the real checkout', () => {
        assert.equal(scheduledCheckoutMinutes(OFFICE_WEEK, '2026-12-07'), 18 * 60);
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

    it('uses 6:00 PM when the office schedule has no checkout', () => {
        assert.equal(overworkedMinutesForRecord({
            date: '2026-12-07',
            timeIn: '09:00',
            timeOut: '19:10',
        }, { staffType: 'office' }), 70);
    });

    it('counts an office checkout after midnight from the scheduled checkout', () => {
        assert.equal(overworkedMinutesForRecord({
            date: '2026-12-07',
            timeIn: '09:00',
            timeOut: '01:00',
            timeOutDate: '2026-12-08',
        }, { staffType: 'office', scheduleWeek: OFFICE_WEEK }), 7 * 60);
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
