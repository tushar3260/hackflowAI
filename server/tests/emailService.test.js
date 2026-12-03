import test from 'node:test';
import assert from 'node:assert/strict';
import {
    sendEmail,
    _setEmailTransporter,
    _resetEmailTransporter
} from '../src/utils/emailService.js';
import {
    buildOtpVerificationTemplate,
    buildPasswordResetTemplate,
    buildJudgeInvitationTemplate
} from '../src/utils/emailTemplates.js';

const ORIGINAL_ENV = { ...process.env };

const restoreEnv = () => {
    for (const key of Object.keys(process.env)) {
        if (!(key in ORIGINAL_ENV)) {
            delete process.env[key];
        }
    }
    Object.assign(process.env, ORIGINAL_ENV);
    _resetEmailTransporter();
};

test.afterEach(() => {
    restoreEnv();
});

test('sendEmail sends single-recipient email using mocked Nodemailer transporter', async () => {
    process.env.SMTP_USER = 'sender@hackflow.test';
    process.env.SMTP_PASS = 'secret_app_pass';
    delete process.env.SMTP_FROM;

    const calls = [];
    _setEmailTransporter({
        sendMail: async (mailOptions) => {
            calls.push(mailOptions);
            return { messageId: '<msg_123@hackflow.test>' };
        }
    });

    const result = await sendEmail({
        to: '  alice@example.com ',
        subject: 'Hello World',
        text: 'Plain text',
        html: '<p>Plain text</p>'
    });

    assert.equal(result.success, true);
    assert.equal(result.messageId, '<msg_123@hackflow.test>');
    assert.deepEqual(result.to, ['alice@example.com']);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].from, '"Hackflow.AI" <sender@hackflow.test>');
    assert.equal(calls[0].to, 'alice@example.com');
});

test('sendEmail supports multiple recipients and deduplicates case-insensitively', async () => {
    process.env.SMTP_USER = 'sender@hackflow.test';
    process.env.SMTP_PASS = 'secret_app_pass';
    process.env.SMTP_FROM = 'Hackflow.AI <noreply@hackflow.test>';

    let capturedPayload = null;
    _setEmailTransporter({
        sendMail: async (mailOptions) => {
            capturedPayload = mailOptions;
            return { messageId: '<msg_multi@hackflow.test>' };
        }
    });

    const result = await sendEmail({
        to: ['Judge1@Example.com', 'judge1@example.com', 'judge2@example.com'],
        subject: 'Multi Test',
        text: 'Hello judges'
    });

    assert.equal(result.success, true);
    assert.deepEqual(result.to, ['Judge1@Example.com', 'judge2@example.com']);
    assert.equal(capturedPayload.from, 'Hackflow.AI <noreply@hackflow.test>');
    assert.equal(capturedPayload.to, 'Judge1@Example.com, judge2@example.com');
});

test('sendEmail fails gracefully when SMTP_USER or SMTP_PASS is missing', async () => {
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    _resetEmailTransporter();

    await assert.rejects(
        () => sendEmail({ to: 'user@example.com', subject: 'Test', text: 'Body' }),
        (err) => err.code === 'EMAIL_CONFIG_ERROR' && err.message.includes('SMTP_USER')
    );
});

test('sendEmail validates required recipient, subject, and content', async () => {
    process.env.SMTP_USER = 'sender@hackflow.test';
    process.env.SMTP_PASS = 'secret_app_pass';
    _setEmailTransporter({ sendMail: async () => ({ messageId: 'x' }) });

    await assert.rejects(
        () => sendEmail({ to: '', subject: 'Test', text: 'Body' }),
        (err) => err.code === 'EMAIL_VALIDATION_ERROR'
    );
    await assert.rejects(
        () => sendEmail({ to: 'not-an-email', subject: 'Test', text: 'Body' }),
        (err) => err.code === 'EMAIL_VALIDATION_ERROR'
    );
    await assert.rejects(
        () => sendEmail({ to: 'user@example.com', subject: '', text: 'Body' }),
        (err) => err.code === 'EMAIL_VALIDATION_ERROR'
    );
    await assert.rejects(
        () => sendEmail({ to: 'user@example.com', subject: 'Subject' }),
        (err) => err.code === 'EMAIL_VALIDATION_ERROR'
    );
});

test('sendEmail surfaces SMTP transport error cleanly without crashing', async () => {
    process.env.SMTP_USER = 'sender@hackflow.test';
    process.env.SMTP_PASS = 'secret_app_pass';

    _setEmailTransporter({
        sendMail: async () => {
            const err = new Error('Invalid login');
            err.code = 'EAUTH';
            throw err;
        }
    });

    await assert.rejects(
        () => sendEmail({ to: 'user@example.com', subject: 'Test', text: 'Body' }),
        (err) => err.code === 'EAUTH' && err.message === 'Invalid login'
    );
});

test('sendEmail enforces timeout when SMTP transport hangs', async () => {
    process.env.SMTP_USER = 'sender@hackflow.test';
    process.env.SMTP_PASS = 'secret_app_pass';
    process.env.EMAIL_TIMEOUT_MS = '30';

    _setEmailTransporter({
        sendMail: () => new Promise(() => {})
    });

    await assert.rejects(
        () => sendEmail({ to: 'user@example.com', subject: 'Test', text: 'Body' }),
        (err) => err.code === 'EMAIL_TIMEOUT'
    );
});

test('sendEmail never logs OTPs, tokens, or SMTP passwords', async () => {
    process.env.SMTP_USER = 'sender@hackflow.test';
    process.env.SMTP_PASS = 'super_secret_smtp_pass_999';

    const logs = [];
    const originalLog = console.log;
    const originalError = console.error;
    console.log = (...args) => logs.push(args.join(' '));
    console.error = (...args) => logs.push(args.join(' '));

    try {
        _setEmailTransporter({
            sendMail: async () => ({ messageId: '<msg_safe@hackflow.test>' })
        });

        await sendEmail({
            to: 'user@example.com',
            subject: 'Verify',
            text: 'OTP is 987654',
            html: '<p>987654</p>'
        });

        const combined = logs.join('\n');
        assert.equal(combined.includes('987654'), false);
        assert.equal(combined.includes('super_secret_smtp_pass_999'), false);
    } finally {
        console.log = originalLog;
        console.error = originalError;
    }
});

test('Email templates generate responsive HTML, plain-text fallback, and escape HTML', () => {
    const otpTpl = buildOtpVerificationTemplate({ name: 'Alice <script>', otp: '123456', isResend: false });
    assert.match(otpTpl.subject, /Verify Your Email/i);
    assert.match(otpTpl.text, /123456/);
    assert.match(otpTpl.html, /123456/);
    assert.equal(otpTpl.html.includes('<script>'), false);

    const resendTpl = buildOtpVerificationTemplate({ name: 'Alice', otp: '654321', isResend: true });
    assert.match(resendTpl.subject, /New Email Verification Code/i);

    const resetTpl = buildPasswordResetTemplate({ name: 'Bob', otp: '777888' });
    assert.match(resetTpl.subject, /Password Reset/i);
    assert.match(resetTpl.text, /777888/);
    assert.match(resetTpl.html, /777888/);

    const judgeTpl = buildJudgeInvitationTemplate({
        hackathonTitle: 'AI Global Hack 2026',
        organizerName: 'Jane Organizer',
        acceptUrl: 'https://hackflow-ai.vercel.app/judge-invite/accept?token=abc123',
        expiresInHours: 48,
        hackathonTheme: 'Generative AI'
    });
    assert.match(judgeTpl.subject, /Invitation to Judge: AI Global Hack 2026/);
    assert.match(judgeTpl.html, /Accept Invitation/);
    assert.match(judgeTpl.html, /https:\/\/hackflow-ai\.vercel\.app\/judge-invite\/accept\?token=abc123/);
    assert.match(judgeTpl.html, /48 hours/);
    assert.match(judgeTpl.text, /https:\/\/hackflow-ai\.vercel\.app\/judge-invite\/accept\?token=abc123/);
});
