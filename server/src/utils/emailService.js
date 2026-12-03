import nodemailer from 'nodemailer';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Ensure .env is loaded even if cwd differs from server/
dotenv.config();
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const EMAIL_ADDRESS_REGEX = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const DEFAULT_TIMEOUT_MS = 15000;

let customTransporter = null;

/**
 * Override or clear the email transporter (intended for automated testing).
 * @param {object|null} transporter
 */
export const _setEmailTransporter = (transporter) => {
    customTransporter = transporter;
};

export const _resetEmailTransporter = () => {
    customTransporter = null;
};

const getTransporter = () => {
    if (customTransporter) {
        return customTransporter;
    }

    const user = process.env.SMTP_USER?.trim();
    const pass = process.env.SMTP_PASS?.trim();
    const host = process.env.SMTP_HOST?.trim() || 'smtp.gmail.com';
    const port = parseInt(process.env.SMTP_PORT, 10) || 587;
    const parsedTimeout = Number(process.env.EMAIL_TIMEOUT_MS);
    const timeoutMs = Number.isFinite(parsedTimeout) && parsedTimeout > 0
        ? parsedTimeout
        : DEFAULT_TIMEOUT_MS;

    if (!user || !pass) {
        const err = new Error('Email service is not configured: missing SMTP_USER or SMTP_PASS.');
        err.code = 'EMAIL_CONFIG_ERROR';
        throw err;
    }

    // If explicit SMTP_HOST & SMTP_PORT are set (e.g. 587 STARTTLS), honor them directly.
    // Use service: 'gmail' only when SMTP_SERVICE=gmail or when port 465 is requested for Gmail.
    if (process.env.SMTP_SERVICE === 'gmail' || (host.includes('gmail') && !process.env.SMTP_PORT)) {
        return nodemailer.createTransport({
            service: 'gmail',
            auth: { user, pass },
            family: 4,
            connectionTimeout: timeoutMs,
            greetingTimeout: timeoutMs,
            socketTimeout: timeoutMs
        });
    }

    return nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: { user, pass },
        family: 4,
        connectionTimeout: timeoutMs,
        greetingTimeout: timeoutMs,
        socketTimeout: timeoutMs,
        tls: {
            rejectUnauthorized: process.env.NODE_ENV === 'production'
        }
    });
};

const resolveFromAddress = () => {
    const customFrom = process.env.SMTP_FROM?.trim();
    if (customFrom) return customFrom;
    const user = process.env.SMTP_USER?.trim();
    return `"Hackflow.AI" <${user}>`;
};

const normalizeRecipients = (to) => {
    const rawList = Array.isArray(to) ? to : [to];
    const normalized = rawList
        .filter((item) => typeof item === 'string')
        .map((item) => item.trim())
        .filter(Boolean);

    const seen = new Set();
    const unique = [];
    for (const email of normalized) {
        const key = email.toLowerCase();
        if (!seen.has(key)) {
            seen.add(key);
            unique.push(email);
        }
    }

    if (unique.length === 0) {
        const err = new Error('Recipient email address ("to") is required.');
        err.code = 'EMAIL_VALIDATION_ERROR';
        throw err;
    }

    const invalid = unique.filter((email) => !EMAIL_ADDRESS_REGEX.test(email));
    if (invalid.length > 0) {
        const err = new Error(`Invalid recipient email address: ${invalid[0]}`);
        err.code = 'EMAIL_VALIDATION_ERROR';
        throw err;
    }

    return unique;
};

const withTimeout = (promise, timeoutMs) => {
    let timerId;
    const timeoutPromise = new Promise((_, reject) => {
        timerId = setTimeout(() => {
            const err = new Error(`Email request timed out after ${timeoutMs}ms.`);
            err.code = 'EMAIL_TIMEOUT';
            reject(err);
        }, timeoutMs);
    });

    return Promise.race([promise, timeoutPromise]).finally(() => {
        clearTimeout(timerId);
    });
};

/**
 * Send a transactional email via Nodemailer SMTP.
 * Never logs OTPs, tokens, passwords, or SMTP credentials.
 */
export const sendEmail = async ({ to, subject, text, html, replyTo }) => {
    try {
        const recipients = normalizeRecipients(to);

        if (!subject || typeof subject !== 'string' || !subject.trim()) {
            const err = new Error('Email subject is required.');
            err.code = 'EMAIL_VALIDATION_ERROR';
            throw err;
        }

        const hasHtml = typeof html === 'string' && html.trim().length > 0;
        const hasText = typeof text === 'string' && text.trim().length > 0;
        if (!hasHtml && !hasText) {
            const err = new Error('Email content requires at least "html" or "text".');
            err.code = 'EMAIL_VALIDATION_ERROR';
            throw err;
        }

        const transporter = getTransporter();
        const from = resolveFromAddress();

        const parsedTimeout = Number(process.env.EMAIL_TIMEOUT_MS);
        const timeoutMs = Number.isFinite(parsedTimeout) && parsedTimeout > 0
            ? parsedTimeout
            : DEFAULT_TIMEOUT_MS;

        const info = await withTimeout(
            transporter.sendMail({
                from,
                to: recipients.join(', '),
                subject: subject.trim(),
                ...(hasText ? { text } : {}),
                ...(hasHtml ? { html } : {}),
                ...(replyTo ? { replyTo } : {})
            }),
            timeoutMs
        );

        const messageId = info?.messageId || null;
        console.log(`✅ Email delivered via SMTP (id=${messageId || 'unknown'}, recipients=${recipients.length})`);

        return {
            success: true,
            id: messageId,
            messageId,
            to: recipients
        };
    } catch (error) {
        const safeCode = error?.code || error?.name || 'EMAIL_ERROR';
        console.error(`❌ Error sending email (${safeCode}): ${error?.message || 'Unknown error'}`);
        throw error;
    }
};
