import assert from 'node:assert/strict';
import test from 'node:test';
import { clusterWorkOrderTasks, taskNameWithChecklistSection, visibleWorkOrderLeaves, workOrderPendingTitle } from './workOrderTaskLabel.js';

function task(partial) {
    return {
        actionId: partial.actionId,
        requestType: partial.requestType,
        workOrderNo: 'WO-26-006',
        status: partial.status,
        taskName: partial.taskName,
        requestDate: partial.requestDate || '2026-11-28T10:00:00.000Z',
    };
}

test('a created work order shows the work order description', () => {
    const task = {
        requestType: 'Work Order Project',
        taskName: 'New work order created — Work order create',
        projectName: 'MOTIF I',
        workOrderDescription: 'COMPLETE ELV WORK',
    };
    assert.equal(taskNameWithChecklistSection(task, task.taskName), 'COMPLETE ELV WORK');
    assert.equal(taskNameWithChecklistSection({
        requestType: 'Work Order Project',
        taskName: 'New work order created — MOTIF I',
        projectName: 'MOTIF I',
        workOrderDescription: 'testing work order',
    }), 'testing work order');
    assert.equal(taskNameWithChecklistSection({
        requestType: 'Work Order Project',
        taskName: 'New work order created — Work order create',
    }), 'New work order created');
});

test('a work order with open tasks lists only the pending steps', () => {
    const created = task({ actionId: 'root', requestType: 'Work Order Project', status: 'Pending', taskName: 'New work order created' });
    const cancelled = task({ actionId: 'kick', requestType: 'Work Order Checklist', status: 'Cancelled', taskName: 'Sales kick off' });
    const lpo = task({ actionId: 'lpo', requestType: 'Work Order LPO', status: 'Pending', taskName: 'LPO' });
    const boq = task({ actionId: 'boq', requestType: 'Work Order Actual BOQ', status: 'Pending', taskName: 'BOQ' });
    const blocks = clusterWorkOrderTasks([created, cancelled, lpo, boq]);
    assert.equal(blocks.length, 1);
    assert.equal(blocks[0].type, 'tree');
    assert.deepEqual(blocks[0].leaves.map((row) => row.actionId).sort(), ['boq', 'lpo']);
});

test('each material request approval keeps its own number', () => {
    const first = task({
        actionId: 'mr-1',
        requestType: 'Work Order MR',
        status: 'Pending',
        taskName: 'Approve MR-WO-26-008-001 on WO-26-008',
    });
    const second = task({
        actionId: 'mr-2',
        requestType: 'Work Order MR',
        status: 'Pending',
        taskName: 'MR-WO-26-008-002 pending for approval',
    });
    assert.equal(workOrderPendingTitle(first, 'Raseel M'), 'MR-WO-26-008-001 pending for approval');
    assert.equal(workOrderPendingTitle(second, 'Raseel M'), 'MR-WO-26-008-002 pending for approval');
});

test('a submitted MOM is a pending approval under the work order', () => {
    const mom = task({ actionId: 'mom', requestType: 'Work Order MOM', status: 'Pending', taskName: 'Approve the MOM on WO-26-006' });
    assert.equal(workOrderPendingTitle(mom, 'Raseel M'), 'MOM pending with Raseel M');
    const row = task({ actionId: 'row', requestType: 'Work Order MOM', status: 'Pending', taskName: 'Add BOQ preparation' });
    assert.equal(workOrderPendingTitle(row, 'Raseel M'), 'Add BOQ preparation pending with Raseel M');
    const boq = task({ actionId: 'boq-title', requestType: 'Work Order Actual BOQ', status: 'Pending', taskName: 'Actual BOQ' });
    assert.equal(workOrderPendingTitle(boq, 'Raseel M'), 'Actual BOQ pending with Raseel M');
});

test('a status filter keeps the finished tasks that matched', () => {
    const created = task({ actionId: 'root', requestType: 'Work Order Project', status: 'Pending', taskName: 'New work order created' });
    const done = task({ actionId: 'kick', requestType: 'Work Order Checklist', status: 'Completed', taskName: 'Sales kick off' });
    const pendingOnly = clusterWorkOrderTasks([created], [created, done], { showFinished: true });
    assert.equal(pendingOnly[0].type, 'task');
    assert.equal(pendingOnly[0].task.actionId, 'root');
    const completedOnly = clusterWorkOrderTasks([done], [created, done], { showFinished: true });
    assert.equal(completedOnly[0].task.actionId, 'kick');
});

test('a cancelled-only list still shows those finished tasks', () => {
    const leaves = [
        task({ actionId: 'kick', requestType: 'Work Order Checklist', status: 'Cancelled', taskName: 'Sales kick off' }),
        task({ actionId: 'mom', requestType: 'Work Order Checklist', status: 'Cancelled', taskName: 'MOM' }),
    ];
    assert.equal(visibleWorkOrderLeaves(leaves, false).length, 2);
});
