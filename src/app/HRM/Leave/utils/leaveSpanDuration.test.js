import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEmployeeLeaveRows, inclusiveLeaveDays, leaveDurationLabel, leaveGroupDayCount, tallyLeaveDays } from './leaveSpanDuration.js';

test('counts every day from the start date through the end date', () => {
    assert.equal(inclusiveLeaveDays('2028-01-12', '2028-02-09'), 29);
    assert.equal(inclusiveLeaveDays('2028-01-12', '2028-01-12'), 1);
    assert.equal(inclusiveLeaveDays('2028-02-09', '2028-01-12'), 0);
    assert.equal(inclusiveLeaveDays('', '2028-01-12'), 0);
});

test('labels the leave duration, including half and quarter days', () => {
    assert.equal(
        leaveDurationLabel({ startDateKey: '2028-01-12', endDateKey: '2028-02-09', endDate: '9 February 2028' }),
        '29 days',
    );
    assert.equal(
        leaveDurationLabel({ startDateKey: '2028-01-12', endDateKey: '2028-01-12', endDate: '12 January 2028' }),
        '1 day',
    );
    assert.equal(
        leaveDurationLabel({ startDateKey: '2028-01-12', endDateKey: '2028-01-12', endDate: 'Half day · AM' }),
        '0.5 day',
    );
    assert.equal(
        leaveDurationLabel({ startDateKey: '2028-01-12', endDateKey: '2028-01-12', endDate: 'Quarter day' }),
        '0.25 day',
    );
    assert.equal(leaveDurationLabel({ startDateKey: '', endDateKey: '' }), '');
});

test('a 15-day annual leave request counts as 15 used days, not 1 request', () => {
    const rows = [];
    for (let day = 7; day <= 13; day += 1) {
        rows.push({
            date: `2026-12-${String(day).padStart(2, '0')}`,
            statusKey: 'on_leave',
            requestedStatusKey: 'on_leave',
            leaveRequestStatus: 'approved',
            leaveRequestGroupId: 'annual-15',
            leaveRequestFromDate: '2026-12-07',
            leaveRequestToDate: '2026-12-21',
        });
    }
    const tally = tallyLeaveDays(rows, 'on_leave', { from: '2026-12-01', to: '2026-12-31' });
    assert.equal(tally.requested, 15);
    assert.equal(tally.approved, 15);
    assert.equal(tally.used, 15);
    assert.equal(leaveGroupDayCount(rows, { from: '2026-12-01', to: '2026-12-31' }), 15);
});

test('approved days after yesterday are not used and do not come out of the balance count', () => {
    const rows = [{
        date: '2026-12-07',
        statusKey: 'on_leave',
        requestedStatusKey: 'on_leave',
        leaveRequestStatus: 'approved',
        leaveRequestGroupId: 'future-annual',
        leaveRequestFromDate: '2026-12-07',
        leaveRequestToDate: '2027-01-05',
    }];
    const december = tallyLeaveDays(rows, 'on_leave', {
        from: '2026-12-01',
        to: '2026-12-31',
        usedThrough: '2026-12-14',
    });
    assert.equal(december.requested, 25);
    assert.equal(december.approved, 25);
    assert.equal(december.used, 8);
});

test('days outside the selected month are left out of that month count', () => {
    const rows = [{
        date: '2026-12-20',
        statusKey: 'on_leave',
        requestedStatusKey: 'on_leave',
        leaveRequestStatus: 'approved',
        leaveRequestGroupId: 'cross',
        leaveRequestFromDate: '2026-12-20',
        leaveRequestToDate: '2027-01-03',
    }];
    const december = tallyLeaveDays(rows, 'on_leave', { from: '2026-12-01', to: '2026-12-31' });
    const january = tallyLeaveDays(rows, 'on_leave', { from: '2027-01-01', to: '2027-01-31' });
    assert.equal(december.used, 12);
    assert.equal(january.used, 3);
});

test('a leave row splits days taken into used and unused', () => {
    const [row] = buildEmployeeLeaveRows([
        {
            date: '2026-12-07',
            statusKey: 'on_leave',
            leaveRequestStatus: 'approved',
            leaveRequestGroupId: 'annual-15',
            leaveRequestFromDate: '2026-12-07',
            leaveRequestToDate: '2026-12-21',
            leaveRequestedAt: '2026-12-01T08:00:00.000Z',
        },
        {
            date: '2026-12-08',
            statusKey: 'on_leave',
            leaveRequestStatus: 'approved',
            leaveRequestGroupId: 'annual-15',
            leaveRequestFromDate: '2026-12-07',
            leaveRequestToDate: '2026-12-21',
            leaveRequestedAt: '2026-12-01T08:00:00.000Z',
        },
    ], { todayKey: '2026-12-14' });
    assert.equal(row.leaveType, 'Annual Leave');
    assert.equal(row.appliedKey, '2026-12-01');
    assert.equal(row.fromKey, '2026-12-07');
    assert.equal(row.toKey, '2026-12-21');
    assert.equal(row.daysTaken, 15);
    assert.equal(row.used, 7);
    assert.equal(row.unused, 8);
});

test('a comp off day is not also an authorized leave day', () => {
    const records = [
        {
            date: '2026-11-04',
            statusKey: 'authorized_leave',
            requestedStatusKey: 'authorized_leave',
            leaveRequestStatus: 'approved',
            leaveRequestFromDate: '2026-11-04',
            leaveRequestToDate: '2026-11-04',
            leaveRequestedAt: '2026-11-05T08:00:00.000Z',
            flexibleFromOtDate: '2026-11-03',
            leaveDeductionTimes: 2,
        },
        {
            date: '2026-11-04',
            statusKey: 'compoff_leave',
            leaveRequestFromDate: '2026-11-04',
            leaveRequestToDate: '2026-11-04',
        },
        {
            date: '2026-11-20',
            statusKey: 'authorized_leave',
            requestedStatusKey: 'authorized_leave',
            leaveRequestStatus: 'approved',
            leaveRequestFromDate: '2026-11-20',
            leaveRequestToDate: '2026-11-20',
            leaveRequestedAt: '2026-11-21T08:00:00.000Z',
        },
    ];
    const rows = buildEmployeeLeaveRows(records, { todayKey: '2026-12-18' });
    const november4 = rows.filter((row) => row.fromKey === '2026-11-04');
    assert.equal(november4.length, 1);
    assert.equal(november4[0].leaveType, 'Comp Off Leave');
    assert.equal(november4[0].daysTaken, 1);
    const authorized = tallyLeaveDays(records, 'authorized_leave', {
        from: '2026-11-01',
        to: '2026-11-30',
    });
    const compOff = tallyLeaveDays(records, 'compoff_leave', {
        from: '2026-11-01',
        to: '2026-11-30',
    });
    assert.equal(authorized.used, 1);
    assert.equal(compOff.used, 1);
});

test('rejected leave is not counted', () => {
    const tally = tallyLeaveDays([
        {
            date: '2026-12-07',
            statusKey: 'on_leave',
            requestedStatusKey: 'on_leave',
            leaveRequestStatus: 'rejected',
            leaveRequestGroupId: 'nope',
            leaveRequestFromDate: '2026-12-07',
            leaveRequestToDate: '2026-12-21',
        },
    ], 'on_leave', { from: '2026-12-01', to: '2026-12-31' });
    assert.equal(tally.requested, 0);
    assert.equal(tally.approved, 0);
    assert.equal(tally.used, 0);
});
