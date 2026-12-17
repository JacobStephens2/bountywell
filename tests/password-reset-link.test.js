const { describe, it, before, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const bcrypt = require('bcryptjs');
const nodemailer = require('nodemailer');

const dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bountywell-password-reset-link-'));
const dbPath = path.join(dbDir, 'accounts.db');

process.env.JWT_SECRET = 'password-reset-link-test-secret';
process.env.BOUNTYWELL_DB_PATH = dbPath;
delete process.env.APP_URL;

const app = require('../server');
const { db } = require('../db');
const { renderPasswordResetEmail } = require('../api');

const sentMail = [];

function request(port, headers, body) {
    return new Promise((resolve, reject) => {
        const payload = Buffer.from(JSON.stringify(body));
        const req = http.request({
            host: '127.0.0.1',
            port,
            method: 'POST',
            path: '/api/forgot-password',
            headers: {
                ...headers,
                'Content-Type': 'application/json',
                'Content-Length': payload.length,
            },
        }, (res) => {
            const chunks = [];
            res.on('data', (chunk) => chunks.push(chunk));
            res.on('end', () => {
                resolve({
                    status: res.statusCode,
                    body: Buffer.concat(chunks).toString('utf8'),
                });
            });
        });
        req.on('error', reject);
        req.write(payload);
        req.end();
    });
}

function insertAccount(email) {
    db.prepare(
        'INSERT INTO users (email, password_hash) VALUES (?, ?)'
    ).run(email, bcrypt.hashSync('original-password', 10));
}

function resetLinkFrom(text, origin) {
    const escapedOrigin = origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = text.match(new RegExp(escapedOrigin + '\\?reset=([0-9a-f]{64})'));
    assert.ok(match, text);
    return match[0];
}

describe('password reset link origin', () => {
    let server;
    let port;

    before(async () => {
        mock.method(nodemailer, 'createTransport', () => ({
            sendMail(message) {
                sentMail.push(message);
                return Promise.resolve({ messageId: 'password-reset-link-test' });
            },
        }));
        server = await new Promise((resolve) => {
            const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
        });
        port = server.address().port;
    });

    after(() => new Promise((resolve, reject) => {
        mock.restoreAll();
        const cleanup = () => {
            db.close();
            fs.rmSync(dbDir, { recursive: true, force: true });
            resolve();
        };
        if (!server) {
            cleanup();
            return;
        }
        server.close((err) => err ? reject(err) : cleanup());
    }));

    it('emails a reset link on the allowlisted origin when the request host is someone else', async () => {
        delete process.env.APP_URL;
        process.env.SMTP_HOST = 'smtp.example';
        sentMail.length = 0;
        insertAccount('reset-link@example.com');

        const response = await request(port, {
            Host: 'poisoned.example',
            'X-Forwarded-Host': 'forwarded.example',
            'X-Forwarded-Proto': 'https',
        }, { email: 'reset-link@example.com' });

        assert.equal(response.status, 200);
        assert.equal(sentMail.length, 1);
        const mail = sentMail[0];
        const resetLink = resetLinkFrom(mail.text, 'https://bountywell.com');
        assert.equal(new URL(resetLink).origin, 'https://bountywell.com');
        assert.equal(mail.text.includes('poisoned.example'), false);
        assert.equal(mail.text.includes('forwarded.example'), false);
        assert.equal(mail.html.includes('poisoned.example'), false);
        assert.equal(mail.html.includes('forwarded.example'), false);
        assert.equal(mail.html.includes('127.0.0.1'), false);
        assert.equal(
            mail.html,
            '<p>Reset your password by clicking the link below (expires in 1 hour):</p>'
            + `<p><a href="${resetLink}">${resetLink}</a></p>`
            + '<p>If you did not request this, you can ignore this email.</p>'
        );
    });

    it('emails a reset link on APP_URL when that origin is allowlisted', async () => {
        process.env.APP_URL = 'https://bountywell.app';
        process.env.SMTP_HOST = 'smtp.example';
        sentMail.length = 0;
        insertAccount('app-url-link@example.com');

        const response = await request(port, {
            Host: 'poisoned.example',
            'X-Forwarded-Host': 'forwarded.example',
            'X-Forwarded-Proto': 'http',
        }, { email: 'app-url-link@example.com' });

        assert.equal(response.status, 200);
        assert.equal(sentMail.length, 1);
        const mail = sentMail[0];
        const resetLink = resetLinkFrom(mail.text, 'https://bountywell.app');
        assert.equal(new URL(resetLink).origin, 'https://bountywell.app');
        assert.equal(mail.text.includes('poisoned.example'), false);
        assert.equal(mail.html.includes('poisoned.example'), false);
        assert.equal(mail.html.includes('forwarded.example'), false);
        assert.equal(mail.html.includes(resetLink), true);
    });

    it('defaults a non-allowlisted APP_URL to the canonical origin', async () => {
        process.env.APP_URL = 'https://bountywell.com.evil.example';
        process.env.SMTP_HOST = 'smtp.example';
        sentMail.length = 0;
        insertAccount('bad-app-url@example.com');

        const response = await request(port, {
            Host: 'poisoned.example',
            'X-Forwarded-Host': 'forwarded.example',
            'X-Forwarded-Proto': 'https',
        }, { email: 'bad-app-url@example.com' });

        assert.equal(response.status, 200);
        assert.equal(sentMail.length, 1);
        const mail = sentMail[0];
        const resetLink = resetLinkFrom(mail.text, 'https://bountywell.com');
        assert.equal(new URL(resetLink).origin, 'https://bountywell.com');
        assert.equal(mail.text.includes('evil.example'), false);
        assert.equal(mail.html.includes('evil.example'), false);
        assert.equal(mail.text.includes('poisoned.example'), false);
        assert.equal(mail.html.includes('poisoned.example'), false);
    });

    it('escapes the reset link in the HTML email', () => {
        const resetLink = 'https://bountywell.com?reset=ab"cd&ef<gh>\'ij';
        const rendered = renderPasswordResetEmail(resetLink);
        assert.equal(
            rendered.text,
            'Reset your password by visiting this link (expires in 1 hour):\n\n'
            + resetLink
            + '\n\nIf you did not request this, you can ignore this email.'
        );
        assert.equal(
            rendered.html,
            '<p>Reset your password by clicking the link below (expires in 1 hour):</p>'
            + '<p><a href="https://bountywell.com?reset=ab&quot;cd&amp;ef&lt;gh&gt;&#39;ij">'
            + 'https://bountywell.com?reset=ab&quot;cd&amp;ef&lt;gh&gt;&#39;ij</a></p>'
            + '<p>If you did not request this, you can ignore this email.</p>'
        );
    });
});
