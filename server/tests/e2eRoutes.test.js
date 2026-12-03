import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { PassThrough } from 'node:stream';
import express from 'express';
import cors from 'cors';
import jwt from 'jsonwebtoken';

import User from '../src/models/User.js';
import Hackathon from '../src/models/Hackathon.js';
import Team from '../src/models/Team.js';
import HackathonParticipantProfile from '../src/models/HackathonParticipantProfile.js';
import Submission from '../src/models/Submission.js';
import LeaderboardSnapshot from '../src/models/LeaderboardSnapshot.js';

import authRoutes from '../src/routes/authRoutes.js';
import hackathonRoutes from '../src/routes/hackathonRoutes.js';
import teamRoutes from '../src/routes/teamRoutes.js';
import submissionRoutes from '../src/routes/submissionRoutes.js';
import evaluationRoutes from '../src/routes/evaluationRoutes.js';
import leaderboardRoutes from '../src/routes/leaderboardRoutes.js';
import participantProfileRoutes from '../src/routes/participantProfileRoutes.js';
import participationRoutes from '../src/routes/participationRoutes.js';
import { _resetEmailTransporter } from '../src/utils/emailService.js';

const ORIGINAL_ENV = { ...process.env };
const restorePatches = [];

const stubMethod = (obj, key, impl) => {
    const original = obj[key];
    obj[key] = impl;
    restorePatches.push(() => {
        obj[key] = original;
    });
};

const createTestApp = () => {
    const app = express();
    const defaultAllowed = [
        'http://localhost:5173',
        'http://localhost:3000',
        'http://127.0.0.1:5173',
        'https://hackflow-ai.vercel.app'
    ];
    const localhostRegex = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;
    const vercelRegex = /^https:\/\/hackflow-ai(?:-[a-z0-9-]+)?\.vercel\.app$/i;

    app.use(cors({
        origin: (origin, callback) => {
            if (!origin) return callback(null, true);
            const norm = origin.trim().replace(/\/+$/, '');
            if (defaultAllowed.includes(norm) || localhostRegex.test(norm) || vercelRegex.test(norm)) {
                return callback(null, true);
            }
            return callback(new Error('Origin not allowed by CORS'));
        },
        credentials: true
    }));
    app.use(express.json());
    app.use('/api/auth', authRoutes);
    app.use('/api/hackathons', hackathonRoutes);
    app.use('/api/teams', teamRoutes);
    app.use('/api/submissions', submissionRoutes);
    app.use('/api/evaluations', evaluationRoutes);
    app.use('/api/leaderboard', leaderboardRoutes);
    app.use('/api/participant-profile', participantProfileRoutes);
    app.use('/api/participation', participationRoutes);
    app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
    app.use((err, req, res, next) => {
        res.status(err.status || 500).json({ message: err.message });
    });
    return app;
};

/**
 * Dispatch an HTTP request directly through Express without binding a TCP socket.
 */
const invokeApp = (app, { method = 'GET', url, headers = {}, body = null }) => {
    return new Promise((resolve, reject) => {
        const socket = new PassThrough();
        const req = new http.IncomingMessage(socket);
        req.method = method;
        req.url = url;
        req.headers = Object.fromEntries(
            Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])
        );

        let payloadStr = '';
        if (body !== null && body !== undefined) {
            payloadStr = typeof body === 'string' ? body : JSON.stringify(body);
            if (!req.headers['content-type']) {
                req.headers['content-type'] = 'application/json';
            }
            req.headers['content-length'] = String(Buffer.byteLength(payloadStr));
        }

        const res = new http.ServerResponse(req);
        const chunks = [];
        const origWrite = res.write.bind(res);
        const origEnd = res.end.bind(res);

        res.write = (chunk, encoding, cb) => {
            if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
            return origWrite(chunk, encoding, cb);
        };
        res.end = (chunk, encoding, cb) => {
            if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
            const raw = Buffer.concat(chunks).toString('utf8');
            let json = null;
            try {
                json = raw ? JSON.parse(raw) : null;
            } catch {
                json = null;
            }
            const result = {
                status: res.statusCode,
                headers: res.getHeaders(),
                text: raw,
                json
            };
            origEnd(chunk, encoding, cb);
            resolve(result);
        };

        app.handle(req, res, (err) => {
            if (err) reject(err);
        });

        if (payloadStr) {
            req.push(payloadStr);
        }
        req.push(null);
    });
};

const app = createTestApp();

test.beforeEach(() => {
    process.env.JWT_SECRET = 'e2e_test_secret';
    process.env.SMTP_USER = 'sender@hackflow.test';
    process.env.SMTP_PASS = 'secret_pass';
    process.env.FRONTEND_URL = 'https://hackflow-ai.vercel.app';
});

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

test('E2E HTTP: CORS allows localhost and Vercel origins and blocks untrusted origins', async () => {
    for (const origin of [
        'http://localhost:5173',
        'http://localhost:4173',
        'https://hackflow-ai.vercel.app',
        'https://hackflow-ai-git-feat-demo.vercel.app'
    ]) {
        const res = await invokeApp(app, { url: '/api/health', headers: { Origin: origin } });
        assert.equal(res.status, 200);
        assert.equal(res.headers['access-control-allow-origin'], origin);
    }

    const blocked = await invokeApp(app, { url: '/api/health', headers: { Origin: 'https://evil.example.com' } });
    assert.equal(blocked.status, 500);
});

test('E2E HTTP: Hackathon creation & update reject bad dates/weightage and allow valid payload', async () => {
    const orgId = 'org_e2e_1';
    const orgToken = jwt.sign({ id: orgId }, process.env.JWT_SECRET);
    const orgUser = { _id: orgId, id: orgId, name: 'Org', email: 'org@test.com', role: 'organizer' };

    stubMethod(User, 'findById', () => ({ select: async () => orgUser }));

    const storedHackathon = {
        _id: 'hack_e2e_1',
        title: 'Valid Hack',
        createdBy: { toString: () => orgId },
        startDate: '2026-06-01',
        endDate: '2026-06-05',
        rounds: [
            {
                name: 'Round 1',
                order: 1,
                maxScore: 100,
                weightagePercent: 100,
                criteria: [{ title: 'Tech', maxMarks: 100 }]
            }
        ]
    };

    stubMethod(Hackathon, 'create', async (doc) => ({ _id: 'hack_e2e_1', ...doc }));
    stubMethod(Hackathon, 'findById', async (id) => (id === 'hack_e2e_1' ? storedHackathon : null));
    stubMethod(Hackathon, 'findByIdAndUpdate', async (id, updates) => ({ ...storedHackathon, ...updates }));

    // 1. Invalid date range rejected with 400
    const badDatesRes = await invokeApp(app, {
        method: 'POST',
        url: '/api/hackathons',
        headers: { Authorization: `Bearer ${orgToken}` },
        body: {
            title: 'Bad Dates',
            description: 'Desc',
            theme: 'AI',
            startDate: '2026-06-10',
            endDate: '2026-06-01',
            rounds: storedHackathon.rounds
        }
    });
    assert.equal(badDatesRes.status, 400);

    // 2. Valid create succeeds
    const goodCreateRes = await invokeApp(app, {
        method: 'POST',
        url: '/api/hackathons',
        headers: { Authorization: `Bearer ${orgToken}` },
        body: {
            title: 'Valid Hack',
            description: 'Desc',
            theme: 'AI',
            startDate: '2026-06-01',
            endDate: '2026-06-05',
            rounds: storedHackathon.rounds
        }
    });
    assert.equal(goodCreateRes.status, 201);

    // 3. Update rejects invalid weightage
    const badUpdateRes = await invokeApp(app, {
        method: 'PUT',
        url: '/api/hackathons/hack_e2e_1',
        headers: { Authorization: `Bearer ${orgToken}` },
        body: {
            rounds: [{ name: 'R1', order: 1, maxScore: 100, weightagePercent: 50, criteria: [{ title: 'Tech', maxMarks: 100 }] }]
        }
    });
    assert.equal(badUpdateRes.status, 400);

    // 4. Update succeeds and ignores disallowed createdBy overwrite
    const goodUpdateRes = await invokeApp(app, {
        method: 'PUT',
        url: '/api/hackathons/hack_e2e_1',
        headers: { Authorization: `Bearer ${orgToken}` },
        body: {
            title: 'Updated Hack',
            createdBy: 'attacker_id',
            rounds: storedHackathon.rounds
        }
    });
    assert.equal(goodUpdateRes.status, 200);
    assert.equal(goodUpdateRes.json.title, 'Updated Hack');
    assert.notEqual(goodUpdateRes.json.createdBy, 'attacker_id');
});

test('E2E HTTP: Participant profile entering details, team join, submission review & leaderboard auth', async () => {
    const partId = 'part_e2e_1';
    const orgId = 'org_e2e_1';
    const partToken = jwt.sign({ id: partId }, process.env.JWT_SECRET);
    const orgToken = jwt.sign({ id: orgId }, process.env.JWT_SECRET);

    const users = {
        [partId]: { _id: partId, id: partId, name: 'Participant', email: 'p@test.com', role: 'participant' },
        [orgId]: { _id: orgId, id: orgId, name: 'Organizer', email: 'o@test.com', role: 'organizer' }
    };
    stubMethod(User, 'findById', (id) => ({ select: async () => users[id] || null }));

    // 1. Participant profile accepts comma-separated skills and returns 400 on missing required fields
    stubMethod(HackathonParticipantProfile, 'findOne', async () => null);
    stubMethod(HackathonParticipantProfile.prototype, 'save', async function () {
        if (!this.fullName || !this.collegeName) {
            const err = new Error('Missing fields');
            err.name = 'ValidationError';
            throw err;
        }
        return this;
    });

    const badProfileRes = await invokeApp(app, {
        method: 'POST',
        url: '/api/participant-profile/hack_1',
        headers: { Authorization: `Bearer ${partToken}` },
        body: { fullName: 'Alice' }
    });
    assert.equal(badProfileRes.status, 400);

    const goodProfileRes = await invokeApp(app, {
        method: 'POST',
        url: '/api/participant-profile/hack_1',
        headers: { Authorization: `Bearer ${partToken}` },
        body: {
            fullName: 'Alice',
            collegeName: 'MIT',
            yearOfStudy: '3rd Year',
            phone: '9999999999',
            skills: 'React, Node.js, '
        }
    });
    assert.equal(goodProfileRes.status, 201);
    assert.deepEqual(goodProfileRes.json.skills, ['React', 'Node.js']);

    // 2. Team join normalizes lowercase teamCode
    const teamDoc = {
        _id: 'team_1',
        name: 'Builders',
        teamCode: 'AB12CD',
        hackathon: 'hack_1',
        leader: 'leader_1',
        members: ['leader_1'],
        save: async function () { return this; }
    };
    stubMethod(Team, 'findOne', async (q) => {
        if (q.teamCode === 'AB12CD') return teamDoc;
        return null;
    });

    const joinRes = await invokeApp(app, {
        method: 'POST',
        url: '/api/teams/join',
        headers: { Authorization: `Bearer ${partToken}` },
        body: { teamCode: ' ab12cd ' }
    });
    assert.equal(joinRes.status, 200);
    assert.equal(teamDoc.members.includes(partId), true);

    // 3. Organizer can fetch submissions (previously blocked by judgeHackathonGuard)
    const hackDoc = {
        _id: 'hack_1',
        createdBy: { toString: () => orgId },
        judges: [],
        rounds: []
    };
    stubMethod(Hackathon, 'findById', async () => hackDoc);
    stubMethod(Submission, 'find', () => ({
        populate: () => ({
            populate: () => ({
                sort: async () => [{ _id: 'sub_1', roundIndex: 1 }]
            })
        })
    }));

    const subsRes = await invokeApp(app, {
        method: 'GET',
        url: '/api/submissions/hackathon/hack_1/round/1',
        headers: { Authorization: `Bearer ${orgToken}` }
    });
    assert.equal(subsRes.status, 200);

    // 4. Participant cannot trigger leaderboard refresh (403), Organizer can (200)
    const partRefresh = await invokeApp(app, {
        method: 'POST',
        url: '/api/leaderboard/hack_1/refresh',
        headers: { Authorization: `Bearer ${partToken}` }
    });
    assert.equal(partRefresh.status, 403);

    stubMethod(Team, 'find', () => ({ populate: async () => [] }));
    stubMethod(LeaderboardSnapshot, 'create', async (doc) => doc);
    const orgRefresh = await invokeApp(app, {
        method: 'POST',
        url: '/api/leaderboard/hack_1/refresh',
        headers: { Authorization: `Bearer ${orgToken}` }
    });
    assert.equal(orgRefresh.status, 200);
});
