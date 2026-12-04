import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { finishedWorkRoles, openTaskTabs, pinnedAssignee, taskHasReassignee, taskWaitingOnRequester, viewerIsCurrentHolder } from './taskInbox.js';

const requester = {
    requester: true,
    reassignedHolder: false,
    originalAssignee: false,
    assignee: false,
};

describe('task inbox tabs', () => {
    it('puts a task with no assignee on Review Pending for the requester', () => {
        const task = {
            displayStatus: 'Pending',
            assigneeName: '',
            mainAssigneeName: '—',
            requesterName: 'Raj Angadembe',
        };
        assert.equal(taskWaitingOnRequester(task), true);
        assert.deepEqual(openTaskTabs(task, requester), { mine: false, requests: false, review: true });
        assert.deepEqual(openTaskTabs(task, { ...requester, requester: false }), {
            mine: false,
            requests: false,
            review: false,
        });
    });

    it('puts a completion waiting for the requester on Review Pending, even if an assignee is still stored', () => {
        const task = {
            displayStatus: 'Pending Review',
            reviewPending: true,
            assigneeName: 'Raseel Muhammad',
            assigneeId: 'a1',
            requesterName: 'Raj Angadembe',
        };
        assert.equal(taskWaitingOnRequester(task), true);
        assert.deepEqual(openTaskTabs(task, requester), { mine: false, requests: false, review: true });
        assert.equal(openTaskTabs(task, { ...requester, assignee: true }).review, true);
        assert.equal(openTaskTabs(task, { ...requester, assignee: true }).mine, true);
        assert.equal(openTaskTabs(task, { ...requester, assignee: true }).requests, false);
        assert.deepEqual(openTaskTabs(task, { assignee: true }), { mine: true, requests: false, review: false });
        assert.deepEqual(openTaskTabs(task, {}), { mine: false, requests: false, review: false });
    });

    it('keeps a reassignee completion on that employee My Task and the approver on Review Pending', () => {
        const task = {
            displayStatus: 'Pending',
            completionPending: true,
            assigneeName: 'Raseel Muhammad',
            originalAssigneeName: 'Raseel Muhammad',
            reassignedAssigneeName: 'Akhila Prasad',
            reassignedAssigneeId: 'b2',
        };
        assert.deepEqual(openTaskTabs(task, requester), { mine: false, requests: true, review: false });
        assert.deepEqual(openTaskTabs(task, { reassignedHolder: true, assignee: true }), {
            mine: true,
            requests: false,
            review: false,
        });
        assert.deepEqual(openTaskTabs(task, { originalAssignee: true, assignee: true }), {
            mine: false,
            requests: false,
            review: true,
        });
    });

    it('keeps the last assignee in the assignee slot while the requester reviews', () => {
        const pinned = pinnedAssignee({
            displayStatus: 'Pending Review',
            reviewPending: true,
            assigneeName: 'SHAMEEM ABDUL KAREEM (Raseel Muhammad)',
            mainAssigneeName: 'SHAMEEM ABDUL KAREEM (Raseel Muhammad)',
            assigneeRole: 'Purchasing Officer',
            assigneePhoto: 'shameem.jpg',
        });
        assert.equal(pinned.name, 'SHAMEEM ABDUL KAREEM');
        assert.equal(pinned.role, 'Purchasing Officer');
        assert.equal(pinned.photo, 'shameem.jpg');
    });

    it('keeps the last assignee after the requester accepts, not as a reassignee', () => {
        const pinned = pinnedAssignee({
            displayStatus: 'Pending',
            reviewAccepted: true,
            assigneeName: 'Raseel Muhammad',
            mainAssigneeName: 'Raseel Muhammad',
            reassignedAssigneeName: 'SHAMEEM ABDUL KAREEM',
            reassignedAssigneePhoto: 'shameem.jpg',
            assigneeRole: 'Purchasing Officer',
        });
        assert.equal(pinned.name, 'SHAMEEM ABDUL KAREEM');
        assert.equal(pinned.photo, 'shameem.jpg');
        assert.equal(pinned.role, 'Purchasing Officer');
    });

    it('leaves an open assigned task on the normal assignee display', () => {
        assert.equal(pinnedAssignee({
            displayStatus: 'Pending',
            assigneeName: 'Raseel Muhammad',
            assigneeId: 'a1',
        }), null);
    });

    it('keeps a finished task off Review Pending', () => {
        const task = { displayStatus: 'Completed', assigneeName: '', reviewPending: true };
        assert.equal(taskWaitingOnRequester(task), false);
    });

    it('gives a task with no reassignee to the assignee on My Task', () => {
        const task = { displayStatus: 'Pending', assigneeName: 'Raseel Muhammad', assigneeId: 'a1' };
        assert.equal(taskHasReassignee(task), false);
        assert.deepEqual(openTaskTabs(task, { assignee: true }), { mine: true, requests: false, review: false });
    });

    it('gives a reassigned task to the reassignee on My Task and the original assignee on My Requests', () => {
        const task = {
            displayStatus: 'Pending',
            assigneeName: 'Akhila Prasad',
            mainAssigneeName: 'Raseel Muhammad',
            originalAssigneeName: 'Raseel Muhammad',
            reassignedAssigneeName: 'Akhila Prasad',
            reassignedAssigneeId: 'b2',
        };
        assert.equal(taskHasReassignee(task), true);
        assert.deepEqual(openTaskTabs(task, { reassignedHolder: true, assignee: true }), {
            mine: true,
            requests: false,
            review: false,
        });
        assert.deepEqual(openTaskTabs(task, { originalAssignee: true, assignee: true }), {
            mine: false,
            requests: true,
            review: false,
        });
    });

    it('keeps approved work in history for the reassignee, assignee, and requester', () => {
        const task = {
            displayStatus: 'Pending',
            assigneeName: 'Raseel Muhammad',
            assigneeId: 'original',
            finishedBy: [
                { id: 're', name: 'SHAMEEM ABDUL KAREEM', role: 'reassignee' },
                { id: 'original', name: 'Raseel Muhammad', role: 'assignee' },
                { name: 'Raj Angadembe', role: 'requester' },
            ],
        };
        assert.deepEqual(finishedWorkRoles(task, { ids: ['re'], names: ['shameem abdul kareem'] }), ['reassignee']);
        assert.deepEqual(finishedWorkRoles(task, { ids: ['original'], names: ['raseel muhammad'] }), []);
        assert.deepEqual(finishedWorkRoles({ ...task, reviewAccepted: true }, { ids: ['original'], names: ['raseel muhammad'] }), ['assignee']);
        assert.deepEqual(finishedWorkRoles(task, { names: ['raj angadembe'] }), ['requester']);
    });

    it('treats the current assignee as the holder, not the person who handed the task on', () => {
        const manager = { ids: ['pm'], names: ['vishnu p'] };
        const worker = { ids: ['sales'], names: ['raseel m'] };
        const task = {
            assigneeId: 'pm',
            assigneeName: 'VISHNU P',
            originalAssigneeId: 'sales',
            originalAssigneeName: 'Raseel M',
        };
        assert.equal(viewerIsCurrentHolder(task, manager), true);
        assert.equal(viewerIsCurrentHolder(task, worker), false);
        assert.equal(viewerIsCurrentHolder({
            assigneeName: 'Raseel M',
            reassignedAssigneeId: 'pm',
            reassignedAssigneeName: 'VISHNU P',
        }, manager), true);
        assert.equal(viewerIsCurrentHolder({
            assigneeName: 'Raseel M',
            reassignedAssigneeId: 'pm',
            reassignedAssigneeName: 'VISHNU P',
        }, worker), false);
    });

    it('still lists a reassigned task under My Requests when the original assignee also requested it', () => {
        const task = {
            displayStatus: 'Pending',
            reassignedAssigneeName: 'Akhila Prasad',
            originalAssigneeName: 'Raseel Muhammad',
        };
        assert.deepEqual(openTaskTabs(task, { requester: true, originalAssignee: true, assignee: true }), {
            mine: false,
            requests: true,
            review: false,
        });
    });
});
