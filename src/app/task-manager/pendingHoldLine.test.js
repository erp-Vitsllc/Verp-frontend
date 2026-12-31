import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { completionApprovalStatus, listStatus, matchesStatusFilter, pendingHold, taskStatusPresentation, taskWaitingText } from './pendingHoldLine.js';

describe('pending hold line', () => {
    it('names the approval and the employee the task is waiting on', () => {
        const hold = pendingHold({
            status: 'Pending',
            steps: [
                { key: 'created', status: 'Completed', personName: 'Nesmi Shamsudeen' },
                { key: 'reassigned', status: 'In Progress', personName: 'Raseel Muhammad', personId: 'a1' },
                { key: 'admin', status: 'Not Started', personName: 'Vishnu Prasad', personId: 'a2', approvalTitle: 'Admin Approval' },
            ],
        });
        assert.equal(hold.text, 'Pending with Raseel M, Vishnu P');
    });

    it('uses the approval role when the current holder is that approver', () => {
        const hold = pendingHold({
            status: 'Pending',
            steps: [
                { key: 'assigned', status: 'Completed', personName: 'Raseel Muhammad', personId: 'a1' },
                { key: 'admin', status: 'In Progress', personName: 'Vishnu Prasad', personId: 'a2', approvalTitle: 'Admin Approval' },
            ],
        });
        assert.equal(hold.text, 'Pending with Vishnu P');
    });

    it('keeps the approval title when that step was folded into the current assignee', () => {
        const hold = pendingHold({
            status: 'In Progress',
            steps: [
                {
                    key: 'reassigned',
                    status: 'In Progress',
                    personName: 'Vishnu Prasad',
                    personId: 'a2',
                    approvalTitle: 'Admin Approval',
                },
            ],
        });
        assert.equal(hold.text, 'Pending with Vishnu P');
    });

    it('names HR and reportee approvals', () => {
        assert.equal(pendingHold({
            status: 'Pending Due',
            steps: [{ key: 'hr', status: 'In Progress', personName: 'Sara Ali', personId: 'h1' }],
        }).text, 'Pending with Sara A');
        assert.equal(pendingHold({
            status: 'Open',
            steps: [{ key: 'reportee', status: 'In Progress', personName: 'Ali Khan', personId: 'r1' }],
        }).text, 'Pending with Ali K');
    });

    it('falls back to the assignee when the workflow has no named step', () => {
        const hold = pendingHold({
            status: 'Pending Review',
            steps: [],
            assigneeName: 'Raseel Muhammad',
        });
        assert.equal(hold.text, 'Pending with Raseel M');
    });

    it('names every approval that is still waiting', () => {
        const hold = pendingHold({
            status: 'Pending',
            steps: [
                { key: 'reportee', status: 'In Progress', personName: 'Ali Khan', personId: 'r1' },
                { key: 'hr', status: 'Not Started', personName: 'Sara Ali', personId: 'h1', approvalTitle: 'HR Approval' },
                { key: 'assigned', status: 'Not Started', personName: 'Nobody', personId: 'x' },
            ],
        });
        assert.equal(hold.text, 'Pending with Ali K, Sara A');
    });

    it('uses the same sentence from the task fields on the list and the details', () => {
        const task = {
            displayStatus: 'Pending',
            completionPending: true,
            originalAssigneeName: 'Vishnu Prasad',
            reassignedAssigneeName: 'Raseel Muhammad',
            holdSteps: [
                { key: 'completion', status: 'In Progress', personName: 'Vishnu Prasad' },
                { key: 'hr', status: 'Not Started', personName: 'Sara Ali', approvalTitle: 'HR Approval' },
            ],
        };
        assert.equal(taskWaitingText(task).text, 'Pending with Vishnu P, Sara A');
        assert.equal(taskWaitingText({ ...task, displayStatus: 'Completed' }), null);
    });

    it('names the requester when the assignee is gone or the requester still has to approve', () => {
        assert.equal(taskWaitingText({
            displayStatus: 'Pending',
            assigneeName: '',
            mainAssigneeName: '—',
            requesterName: 'Raj Angadembe',
        }).text, 'Waiting for Raj A');
        assert.equal(taskWaitingText({
            displayStatus: 'Pending Review',
            reviewPending: true,
            assigneeName: 'Raseel Muhammad',
            requesterBaseName: 'Farsana Ashraf',
            holdSteps: [{ key: 'assigned', status: 'In Progress', personName: 'Raseel Muhammad' }],
        }).text, 'Waiting for Farsana A');
        assert.equal(taskWaitingText({
            displayStatus: 'Pending',
            taskCategory: 'General Task',
            reviewAccepted: true,
            assigneeName: 'SHAMEEM ABDUL KAREEM',
            requesterName: 'Raseel Muhammad',
            holdSteps: [{ key: 'assigned', status: 'In Progress', personName: 'SHAMEEM ABDUL KAREEM' }],
        }).text, 'Pending with Raseel M');
    });

    it('shows a completed line in green for the requester and a waiting line for everyone else', () => {
        const review = {
            displayStatus: 'Pending Review',
            reviewPending: true,
            assigneeName: 'Raseel Muhammad',
            requesterName: 'Farsana Ashraf',
        };
        assert.deepEqual(completionApprovalStatus(review, true), {
            tone: 'completed',
            text: 'Completed, waiting for Farsana A',
        });
        assert.deepEqual(completionApprovalStatus(review, false), {
            tone: 'waiting',
            text: 'Waiting for Farsana A',
        });
        const handedBack = {
            displayStatus: 'Pending',
            completionPending: true,
            originalAssigneeName: 'Vishnu Prasad',
            reassignedAssigneeName: 'Raseel Muhammad',
            requesterName: 'Raj Angadembe',
        };
        assert.equal(completionApprovalStatus(handedBack, true).text, 'Completed, waiting for Vishnu P');
        assert.equal(completionApprovalStatus(handedBack, true).tone, 'completed');
        assert.equal(completionApprovalStatus(handedBack, false).text, 'Waiting for Vishnu P');
        assert.equal(completionApprovalStatus(handedBack, false).tone, 'waiting');
        assert.equal(completionApprovalStatus({ ...review, displayStatus: 'Completed', status: 'Completed' }, true), null);
    });

    it('names the requester after an assignee or reassignee completes a general task', () => {
        const sentForReview = {
            displayStatus: 'Pending Review',
            status: 'Pending',
            completionPending: true,
            taskCategory: 'General Task',
            assigneeName: 'Raseel Muhammad',
            mainAssigneeName: 'Raseel Muhammad',
            requesterName: 'NESMI SHAMSUDLEEN',
            requesterBaseName: 'NESMI SHAMSUDLEEN',
        };
        assert.equal(completionApprovalStatus(sentForReview, false).text, 'Waiting for NESMI S');
        assert.equal(taskWaitingText(sentForReview).text, 'Waiting for NESMI S');
        assert.equal(completionApprovalStatus(sentForReview, true).text, 'Completed, waiting for NESMI S');

        const reassigned = {
            ...sentForReview,
            reviewPending: true,
            originalAssigneeName: 'Vishnu Prasad',
            reassignedAssigneeName: 'Raseel Muhammad',
        };
        assert.equal(completionApprovalStatus(reassigned, false).text, 'Waiting for NESMI S');
        assert.equal(taskWaitingText(reassigned).text, 'Waiting for NESMI S');
    });

    it('stays hidden once the task is finished', () => {
        const steps = [{ key: 'reassigned', status: 'In Progress', personName: 'Raseel Muhammad', personId: 'a1' }];
        assert.equal(pendingHold({ status: 'Completed', steps }), null);
        assert.equal(pendingHold({ status: 'Closed', steps }), null);
        assert.equal(pendingHold({ status: 'Cancelled', steps }), null);
        assert.equal(pendingHold({ status: 'Rejected', steps }), null);
        assert.equal(pendingHold({ status: 'Pending', steps, finished: true }), null);
        assert.equal(pendingHold({ status: 'Pending', steps: null }), null);
    });

    it('uses the same status words on the list and the details page', () => {
        const completed = { displayStatus: 'Completed', status: 'Completed', assigneeName: 'Raseel Muhammad' };
        assert.equal(listStatus(completed), 'Completed');
        assert.equal(taskStatusPresentation(completed, false).text, 'Completed');

        const pending = { displayStatus: 'Pending', status: 'Pending', assigneeName: 'Raseel Muhammad', holdSteps: [] };
        assert.equal(taskStatusPresentation(pending, false).text, 'Pending with Raseel M');
        assert.equal(listStatus({ displayStatus: 'Pending Due' }), 'Overdue');
        assert.equal(listStatus({ displayStatus: 'In Progress' }), 'Pending');
        assert.equal(taskStatusPresentation({ displayStatus: 'Pending Due', assigneeName: 'Raseel Muhammad', holdSteps: [] }, false).text, 'Pending with Raseel M');
    });

    it('keeps a cancelled task off the pending filter', () => {
        const cancelled = { displayStatus: 'Cancelled', status: 'Cancelled', taskName: 'Excess fuel limit check' };
        assert.equal(listStatus(cancelled), 'Cancelled');
        assert.equal(matchesStatusFilter(cancelled, 'Pending'), false);
        assert.equal(matchesStatusFilter({ displayStatus: 'Pending', status: 'Cancelled' }, 'Pending'), false);
        assert.equal(matchesStatusFilter({ displayStatus: 'Dismissed' }, 'Pending'), false);
        assert.equal(matchesStatusFilter({ displayStatus: 'Rejected', status: 'Rejected' }, 'Pending'), false);
        assert.equal(matchesStatusFilter({ displayStatus: 'Completed', status: 'Completed' }, 'Pending'), false);
        assert.equal(matchesStatusFilter({ displayStatus: 'Pending', status: 'Pending' }, 'Pending'), true);
        assert.equal(matchesStatusFilter({ displayStatus: 'Pending Due', status: 'Pending' }, 'Pending'), true);
        assert.equal(matchesStatusFilter(cancelled, 'All Status'), true);
        assert.equal(listStatus({ displayStatus: 'Rejected', status: 'Rejected' }), 'Cancelled');
        assert.equal(matchesStatusFilter({ displayStatus: 'Rejected' }, 'Rejected'), true);
        assert.equal(matchesStatusFilter({ displayStatus: 'Completed' }, 'Completed'), true);
        assert.equal(matchesStatusFilter({ displayStatus: 'Closed' }, 'Closed'), true);
        assert.equal(matchesStatusFilter(cancelled, 'Cancelled'), true);
        assert.equal(matchesStatusFilter({ displayStatus: 'Rejected' }, 'Cancelled'), true);
        assert.equal(matchesStatusFilter({ displayStatus: 'Pending' }, 'Cancelled'), false);
    });
});
