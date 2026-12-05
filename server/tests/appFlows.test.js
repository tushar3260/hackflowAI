import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';

import User from '../src/models/User.js';
import Hackathon from '../src/models/Hackathon.js';
import JudgeInvitation from '../src/models/JudgeInvitation.js';
import Team from '../src/models/Team.js';
import Submission from '../src/models/Submission.js';
import Evaluation from '../src/models/Evaluation.js';
import LeaderboardSnapshot from '../src/models/LeaderboardSnapshot.js';

import {
    registerUser,
    verifyEmail,
    resendOtp,
    forgotPassword,
    resetPassword
} from '../src/controllers/authController.js';
import {
    inviteJudge,
    acceptJudgeInvite,
    getJudgeStats
} from '../src/controllers/hackathonController.js';
import { protect } from '../src/middleware/authMiddleware.js';
import { judgeHackathonGuard } from '../src/middleware/judgeMiddleware.js';
import { generateLeaderboard } from '../src/services/leaderboardService.js';
import { submitEvaluation } from '../src/controllers/evaluationController.js';
import { _setEmailTransporter, _resetEmailTransporter } from '../src/utils/emailService.js';

const ORIGINAL_ENV = { ...process.env };

const createMockRes = () => ({
    statusCode: 200,
    body: null,
    status(code) {
        this.statusCode = code;
        return this;
    },
    json(payload) {
        this.body = payload;
        return this;
    }
});

const restorePatches = [];
const stubMethod = (obj, key, impl) => {
    const original = obj[key];
    obj[key] = impl;
    restorePatches.push(() => {
        obj[key] = original;
    });
};

test.afterEach(() => {
    while (restorePatches.length > 0) {
        restorePatches.pop()();
    }
    for (const key of Object.keys(process.env)) {
        if (!(key in ORIGINAL_ENV)) {
            delete process.env[key];
        }
    }
    Object.assign(process.env, ORIGINAL_ENV);
    _resetEmailTransporter();
});

test('Auth OTP registration, verification, and resend flows work with mocked Nodemailer', async () => {
    process.env.JWT_SECRET = 'test_jwt_secret';
    process.env.SMTP_USER = 'sender@hackflow.test';
    process.env.SMTP_PASS = 'secret';

    const sentEmails = [];
    _setEmailTransporter({
        sendMail: async (mailOptions) => {
            sentEmails.push(mailOptions);
            return { messageId: `msg_${sentEmails.length}` };
        }
    });

    let storedUser = null;
    stubMethod(User, 'findOne', async ({ email }) => {
        return storedUser && storedUser.email === email ? storedUser : null;
    });
    stubMethod(User, 'create', async (doc) => {
        storedUser = {
            _id: 'user_1',
            id: 'user_1',
            ...doc,
            save: async function () {
                return this;
            }
        };
        return storedUser;
    });

    // 1. Register triggers OTP email
    const regRes = createMockRes();
    await registerUser(
        { body: { name: 'Alice', email: '  Alice@Example.com ', password: 'password123', role: 'participant' } },
        regRes
    );
    assert.equal(regRes.statusCode, 201);
    assert.equal(regRes.body.message, 'OTP_SENT');
    assert.equal(regRes.body.email, 'alice@example.com');
    assert.equal(sentEmails.length, 1);

    const otpMatch = sentEmails[0].text.match(/Verification Code: (\d{6})/);
    assert.ok(otpMatch, 'OTP should be present in plain-text email');
    const firstOtp = otpMatch[1];

    // 2. Resend OTP replaces token and sends new email
    const resendRes = createMockRes();
    await resendOtp({ body: { email: 'alice@example.com' } }, resendRes);
    assert.equal(resendRes.statusCode, 200);
    assert.equal(sentEmails.length, 2);

    const secondOtp = sentEmails[1].text.match(/Verification Code: (\d{6})/)[1];

    // 3. Old OTP is rejected, new OTP succeeds
    const badVerifyRes = createMockRes();
    await verifyEmail({ body: { email: 'alice@example.com', otp: firstOtp === secondOtp ? '000000' : firstOtp } }, badVerifyRes);
    assert.equal(badVerifyRes.statusCode, 400);

    const goodVerifyRes = createMockRes();
    await verifyEmail({ body: { email: 'alice@example.com', otp: secondOtp } }, goodVerifyRes);
    assert.equal(goodVerifyRes.statusCode, 200);
    assert.ok(goodVerifyRes.body.token);
    assert.equal(storedUser.isEmailVerified, true);
    assert.equal(storedUser.emailVerificationToken, undefined);
});

test('Forgot password & reset password roll back token on email failure and never log OTP', async () => {
    process.env.JWT_SECRET = 'test_jwt_secret';
    process.env.SMTP_USER = 'sender@hackflow.test';
    process.env.SMTP_PASS = 'secret';

    const userDoc = {
        _id: 'user_2',
        id: 'user_2',
        name: 'Bob',
        email: 'bob@example.com',
        role: 'participant',
        password: 'old',
        isEmailVerified: true,
        save: async function () {
            return this;
        }
    };

    stubMethod(User, 'findOne', async ({ email }) => (email === 'bob@example.com' ? userDoc : null));

    const logs = [];
    const origLog = console.log;
    const origErr = console.error;
    console.log = (...args) => logs.push(args.join(' '));
    console.error = (...args) => logs.push(args.join(' '));

    try {
        _setEmailTransporter({
            sendMail: async () => {
                throw new Error('SMTP connection failed');
            }
        });

        const failRes = createMockRes();
        await forgotPassword({ body: { email: 'BOB@example.com' } }, failRes);
        assert.equal(failRes.statusCode, 500);
        assert.equal(userDoc.resetPasswordToken, undefined);
        assert.equal(userDoc.resetPasswordExpire, undefined);
        assert.equal(logs.join('\n').includes('BACKUP / SERVER LOGS'), false);
    } finally {
        console.log = origLog;
        console.error = origErr;
    }

    const sent = [];
    _setEmailTransporter({
        sendMail: async (mailOptions) => {
            sent.push(mailOptions);
            return { messageId: 'msg_reset_1' };
        }
    });

    const okRes = createMockRes();
    await forgotPassword({ body: { email: 'bob@example.com' } }, okRes);
    assert.equal(okRes.statusCode, 200);
    assert.equal(okRes.body.message, 'OTP_SENT');
    assert.ok(userDoc.resetPasswordToken);

    const resetOtp = sent[0].text.match(/Password Reset Code: (\d{6})/)[1];
    const resetRes = createMockRes();
    await resetPassword({ body: { email: 'bob@example.com', otp: resetOtp, newPassword: 'newpassword123' } }, resetRes);
    assert.equal(resetRes.statusCode, 200);
    assert.equal(resetRes.body.message, 'Password reset successfully');
    assert.equal(userDoc.password, 'newpassword123');
    assert.equal(userDoc.resetPasswordToken, undefined);
});

test('Judge invitation creates token, strips trailing slash, rolls back on email failure, and accepts invite', async () => {
    process.env.SMTP_USER = 'sender@hackflow.test';
    process.env.SMTP_PASS = 'secret';
    process.env.FRONTEND_URL = 'https://hackflow-ai.vercel.app/';

    const hackathonDoc = {
        _id: 'hack_1',
        title: 'HackFlow Cup',
        theme: 'AI',
        startDate: new Date('2026-05-01'),
        endDate: new Date('2026-05-03'),
        createdBy: { toString: () => 'org_1' },
        judges: [],
        save: async function () {
            return this;
        }
    };

    let createdInvite = null;
    let deletedInviteId = null;

    stubMethod(Hackathon, 'findById', async (id) => (id === 'hack_1' ? hackathonDoc : null));
    stubMethod(User, 'findOne', async () => null);
    stubMethod(JudgeInvitation, 'updateMany', async () => ({ modifiedCount: 0 }));
    stubMethod(JudgeInvitation, 'findOne', async (query) => {
        if (query.inviteToken && createdInvite && query.inviteToken === createdInvite.inviteToken && createdInvite.status === 'pending') {
            return createdInvite;
        }
        return null;
    });
    stubMethod(JudgeInvitation, 'create', async (doc) => {
        createdInvite = {
            _id: 'inv_1',
            status: 'pending',
            ...doc,
            save: async function () {
                return this;
            }
        };
        return createdInvite;
    });
    stubMethod(JudgeInvitation, 'findByIdAndDelete', async (id) => {
        deletedInviteId = id;
        createdInvite = null;
    });

    _setEmailTransporter({
        sendMail: async () => {
            throw new Error('SMTP failure');
        }
    });

    const failRes = createMockRes();
    await inviteJudge(
        { params: { id: 'hack_1' }, body: { email: 'Judge@Example.com' }, user: { id: 'org_1', name: 'Org One' } },
        failRes
    );
    assert.equal(failRes.statusCode, 500);
    assert.equal(deletedInviteId, 'inv_1');

    const sent = [];
    _setEmailTransporter({
        sendMail: async (mailOptions) => {
            sent.push(mailOptions);
            return { messageId: 'msg_judge_1' };
        }
    });

    const okRes = createMockRes();
    await inviteJudge(
        { params: { id: 'hack_1' }, body: { email: 'Judge@Example.com' }, user: { id: 'org_1', name: 'Org One' } },
        okRes
    );
    assert.equal(okRes.statusCode, 200);
    assert.equal(sent.length, 1);

    const urlMatch = sent[0].text.match(/https:\/\/hackflow-ai\.vercel\.app\/judge-invite\/accept\?token=([a-f0-9]+)/);
    assert.ok(urlMatch, 'Invite URL should not have double slashes');
    const rawToken = urlMatch[1];
    assert.equal(
        crypto.createHash('sha256').update(rawToken).digest('hex'),
        createdInvite.inviteToken
    );

    const acceptRes = createMockRes();
    await acceptJudgeInvite(
        { body: { token: rawToken }, user: { id: 'judge_1', email: 'judge@example.com', role: 'judge' } },
        acceptRes
    );
    assert.equal(acceptRes.statusCode, 200);
    assert.equal(createdInvite.status, 'accepted');
    assert.deepEqual(hackathonDoc.judges, ['judge_1']);
});

test('authMiddleware returns 401 when user was deleted from DB', async () => {
    process.env.JWT_SECRET = 'test_jwt_secret';
    const token = jwt.sign({ id: 'deleted_user' }, process.env.JWT_SECRET);

    stubMethod(User, 'findById', () => ({
        select: async () => null
    }));

    const res = createMockRes();
    let nextCalled = false;
    await protect(
        { headers: { authorization: `Bearer ${token}` } },
        res,
        () => { nextCalled = true; }
    );

    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 401);
});

test('judgeHackathonGuard allows owning organizer as well as assigned judge', async () => {
    const hackathonDoc = {
        _id: 'hack_9',
        createdBy: { toString: () => 'org_9' },
        judges: [{ toString: () => 'judge_9' }]
    };
    stubMethod(Hackathon, 'findById', async () => hackathonDoc);

    let nextOrg = false;
    await judgeHackathonGuard(
        { user: { id: 'org_9', role: 'organizer' }, params: { hackathonId: 'hack_9' }, body: {}, query: {} },
        createMockRes(),
        () => { nextOrg = true; }
    );
    assert.equal(nextOrg, true);

    const otherOrgRes = createMockRes();
    await judgeHackathonGuard(
        { user: { id: 'org_other', role: 'organizer' }, params: { hackathonId: 'hack_9' }, body: {}, query: {} },
        otherOrgRes,
        () => {}
    );
    assert.equal(otherOrgRes.statusCode, 403);

    let nextJudge = false;
    await judgeHackathonGuard(
        { user: { id: 'judge_9', role: 'judge' }, params: { hackathonId: 'hack_9' }, body: {}, query: {} },
        createMockRes(),
        () => { nextJudge = true; }
    );
    assert.equal(nextJudge, true);
});

test('generateLeaderboard uses judgeTotal without double-counting AI score and handles ties', async () => {
    stubMethod(Hackathon, 'findById', async () => ({
        _id: 'hack_lb',
        rounds: [
            {
                order: 1,
                name: 'Finals',
                maxScore: 100,
                weightagePercent: 100,
                scoringMode: 'hybrid',
                judgeWeight: 0.7,
                aiWeight: 0.3
            }
        ]
    }));

    stubMethod(Team, 'find', () => ({
        populate: async () => [
            { _id: 'team_a', name: 'Alpha', teamCode: 'AAA111', members: [] },
            { _id: 'team_b', name: 'Beta', teamCode: 'BBB222', members: [] }
        ]
    }));

    stubMethod(Submission, 'findOne', async ({ team }) => ({
        _id: `sub_${team}`,
        aiScore: { totalAiScore: 80 }
    }));

    stubMethod(Evaluation, 'find', async () => [
        { judgeTotal: 100, finalTotal: 94 }
    ]);

    let savedSnapshot = null;
    stubMethod(LeaderboardSnapshot, 'create', async (doc) => {
        savedSnapshot = doc;
        return doc;
    });

    const snapshot = await generateLeaderboard('hack_lb');
    assert.equal(snapshot.rows.length, 2);
    assert.equal(snapshot.rows[0].totalScore, 94);
    assert.equal(snapshot.rows[1].totalScore, 94);
    assert.equal(snapshot.rows[0].rank, 1);
    assert.equal(snapshot.rows[1].rank, 1);
    assert.ok(savedSnapshot);
});

test('submitEvaluation refreshes leaderboard immediately after saving judge marks', async () => {
    const criterion = {
        _id: { toString: () => 'crit_1' },
        title: 'Innovation',
        maxMarks: 100
    };
    const hackathon = {
        _id: 'hack_submit',
        judges: [{ toString: () => 'judge_1' }],
        roundJudges: new Map(),
        rounds: [{
            order: 1,
            name: 'Round 1',
            status: 'judging',
            scoringMode: 'judge_only',
            judgeWeight: 1,
            aiWeight: 0,
            maxScore: 100,
            weightagePercent: 100,
            criteria: [criterion]
        }]
    };
    const submission = {
        _id: 'sub_1',
        team: 'team_1',
        hackathon: 'hack_submit',
        roundIndex: 1,
        aiScore: null,
        judgeScore: null,
        async save() {
            return this;
        }
    };

    stubMethod(Hackathon, 'findById', async () => hackathon);
    stubMethod(Submission, 'findById', async () => submission);
    stubMethod(Submission, 'findOne', async () => submission);
    stubMethod(Submission, 'find', async () => [submission]);
    stubMethod(Team, 'find', () => ({
        populate: async () => [{
            _id: 'team_1',
            name: 'Team One',
            teamCode: 'TEAM1',
            members: []
        }]
    }));
    stubMethod(Evaluation, 'findOne', async () => null);
    stubMethod(Evaluation, 'create', async (doc) => ({
        ...doc,
        toObject() {
            return doc;
        }
    }));
    stubMethod(Evaluation, 'find', async () => [{
        judgeTotal: 80,
        finalTotal: 80
    }]);

    let savedSnapshot = null;
    stubMethod(LeaderboardSnapshot, 'create', async (doc) => {
        savedSnapshot = doc;
        return doc;
    });

    const res = createMockRes();
    await submitEvaluation({
        user: { id: 'judge_1', role: 'judge' },
        body: {
            submissionId: 'sub_1',
            hackathonId: 'hack_submit',
            scores: [{ criteriaId: 'crit_1', givenMarks: 80, comment: 'Good' }],
            comments: 'Evaluated via Web'
        }
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(submission.judgeScore.status, 'scored');
    assert.equal(savedSnapshot.rows[0].totalScore, 80);
});

test('getJudgeStats calculates real completed and pending review counts', async () => {
    stubMethod(Hackathon, 'find', async () => [{ _id: 'h1' }]);
    stubMethod(Submission, 'find', () => ({
        select: async () => [{ _id: 's1' }, { _id: 's2' }, { _id: 's3' }]
    }));
    stubMethod(Evaluation, 'countDocuments', async () => 2);

    const res = createMockRes();
    await getJudgeStats({ user: { id: 'j1' } }, res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { assigned: 1, completed: 2, pending: 1 });
});
