import assert from 'node:assert/strict';
import test from 'node:test';
import { daysBetween, workflowPoints } from './workflowPoints.js';

test('days between two dates is the calendar span, and the same day is 0', () => {
    assert.equal(daysBetween('2026-11-28', '2026-11-28'), 0);
    assert.equal(daysBetween('2026-11-28', '2026-12-05'), 7);
    assert.equal(daysBetween('2026-12-05', '2026-11-28'), null);
    assert.equal(daysBetween('', '2026-11-28'), null);
});

test('a new work order lists creation, kick off, MOM, then the MOM points', () => {
    const names = workflowPoints({
        createdOn: '2026-11-28',
        createdByName: 'Raseel Muhammad',
        salesKickOff: { status: 'pending', pendingWith: 'Raseel Muhammad' },
    }).map((point) => point.taskName);
    assert.deepEqual(names.slice(0, 4), ['WO creation', 'Sales kick off', 'MOM', 'Add BOQ preparation']);
    assert.equal(names.at(-1), 'Close work order');
    assert.equal(names.length, 12);
});

test('days taken follows the previous completion through the MOM points', () => {
    const points = workflowPoints({
        createdOn: '2026-11-28',
        createdByName: 'Raseel Muhammad',
        salesKickOff: { status: 'completed', pendingWith: 'Coordinator', completedAt: '2026-11-30T08:00:00.000Z' },
        momStatus: 'approved',
        momDecidedAt: '2026-12-02T10:00:00.000Z',
        momDecidedByName: 'Project Manager',
        momReady: true,
        mom: [
            { id: 'boq', taskName: 'Add BOQ preparation', assigneeName: 'Buyer', completionDate: '2026-12-06' },
            { id: 'blank', taskName: '', assigneeName: '', completionDate: '' },
            { id: 'section', kind: 'header', title: 'Site' },
            { id: 'mr', taskName: 'MR completion', assigneeName: 'Store', completionDate: '2026-12-10' },
        ],
    });
    const byName = new Map(points.filter((point) => point.kind !== 'header').map((point) => [point.taskName, point]));
    assert.equal(byName.get('WO creation').daysTaken, 0);
    assert.equal(byName.get('WO creation').assigned, 'Raseel Muhammad');
    assert.equal(byName.get('WO creation').statusLabel, 'Completed');
    assert.equal(byName.get('Sales kick off').completion, '2026-11-30');
    assert.equal(byName.get('Sales kick off').daysTaken, 2);
    assert.equal(byName.get('MOM').completion, '2026-12-02');
    assert.equal(byName.get('MOM').daysTaken, 2);
    assert.equal(byName.get('MOM').assigned, 'Project Manager');
    assert.equal(byName.get('Add BOQ preparation').daysTaken, 4);
    assert.equal(byName.get('Add BOQ preparation').assigned, 'Buyer');
    assert.equal(byName.get('').daysTaken, null);
    assert.equal(byName.get('MR completion').daysTaken, 4);
    assert.equal(points.find((point) => point.kind === 'header').taskName, 'Site');
});

test('a saved draft stays off the workflow until the MOM is submitted', () => {
    const names = workflowPoints({
        createdOn: '2026-11-28',
        momReady: true,
        momStatus: '',
        mom: [{ id: 'draft', taskName: 'Custom draft', assigneeName: 'Buyer', completionDate: '2026-12-01' }],
    }).map((point) => point.taskName);
    assert.equal(names[3], 'Add BOQ preparation');
    assert.equal(names.includes('Custom draft'), false);
});

test('the workflow keeps the submitted MOM when a later draft is saved', () => {
    const names = workflowPoints({
        createdOn: '2026-11-28',
        momStatus: 'approved',
        momDecidedAt: '2026-12-02T10:00:00.000Z',
        momReady: true,
        mom: [{ id: 'draft', taskName: 'Unsubmitted edit', completionDate: '2026-12-08' }],
        momPublishedReady: true,
        momPublished: [{ id: 'live', taskName: 'Submitted task', assigneeName: 'Buyer', completionDate: '2026-12-06' }],
    }).map((point) => point.taskName);
    assert.equal(names.includes('Submitted task'), true);
    assert.equal(names.includes('Unsubmitted edit'), false);
});

test('MOM completed by defaults to the project manager before it is submitted', () => {
    const mom = workflowPoints({
        createdOn: '2026-11-27',
        createdByName: 'Raseel Muhammad',
        projectManagerName: 'Raseel Muhammad',
        salesKickOff: { status: 'completed', pendingWith: 'Raseel Muhammad', completedAt: '2026-11-27T08:00:00.000Z' },
    }).find((point) => point.id === 'mom');
    assert.equal(mom.assigned, 'Raseel Muhammad');
    assert.equal(mom.completed, false);
    assert.equal(mom.completion, '');
    assert.equal(mom.statusLabel, 'Pending');
});

test('an open kick off and an unapproved MOM have no completion and no days taken', () => {
    const points = workflowPoints({
        createdOn: '2026-11-28',
        createdByName: 'Raseel Muhammad',
        salesKickOff: { status: 'pending', pendingWith: 'Coordinator' },
        momStatus: 'pending',
        projectManagerName: 'Project Manager',
        momReady: true,
        mom: [
            { id: 'boq', taskName: 'Add BOQ preparation', assigneeName: 'Buyer', completionDate: '2026-12-01' },
        ],
    });
    const kick = points.find((point) => point.id === 'sales');
    const mom = points.find((point) => point.id === 'mom');
    const boq = points.find((point) => point.taskName === 'Add BOQ preparation');
    assert.equal(kick.completion, '');
    assert.equal(kick.daysTaken, null);
    assert.equal(kick.completed, false);
    assert.equal(kick.statusLabel, 'Pending on Coordinator');
    assert.equal(mom.completion, '');
    assert.equal(mom.assigned, 'Project Manager');
    assert.equal(mom.daysTaken, null);
    assert.equal(mom.statusLabel, 'Pending on Project Manager');
    assert.equal(boq.daysTaken, 3);
    assert.equal(boq.completed, false);
    assert.equal(boq.statusLabel, 'Pending on Buyer');
});

test('status is completed, or pending on the person who still has the point', () => {
    const points = workflowPoints({
        createdOn: '2026-11-28',
        createdByName: 'Raseel Muhammad',
        salesKickOff: { status: 'completed', pendingWith: 'Coordinator', completedAt: '2026-11-30T08:00:00.000Z' },
        momStatus: 'approved',
        momDecidedAt: '2026-12-02T10:00:00.000Z',
        momDecidedByName: 'Project Manager',
        momReady: true,
        mom: [
            { id: 'done', taskName: 'Add BOQ preparation', assigneeName: 'Buyer', completionDate: '2026-12-06', taskStatus: 'completed', pendingWithName: 'Completed' },
            { id: 'wait', taskName: 'MR completion', assigneeName: 'Store', completionDate: '2026-12-10', taskStatus: 'pending', pendingWithName: 'Project Manager' },
            { id: 'back', taskName: 'Budget submission', assigneeName: 'Accounts', completionDate: '2026-12-12', taskStatus: 'rejected', pendingWithName: 'Project Manager' },
        ],
    });
    const byName = new Map(points.map((point) => [point.taskName, point]));
    assert.equal(byName.get('WO creation').statusLabel, 'Completed');
    assert.equal(byName.get('Sales kick off').statusLabel, 'Completed');
    assert.equal(byName.get('MOM').statusLabel, 'Completed');
    assert.equal(byName.get('Add BOQ preparation').completed, true);
    assert.equal(byName.get('Add BOQ preparation').statusLabel, 'Completed');
    assert.equal(byName.get('MR completion').statusLabel, 'Pending on Project Manager');
    assert.equal(byName.get('Budget submission').statusLabel, 'Pending on Accounts');
});
