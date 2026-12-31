const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');

const root = path.join(__dirname, '..');

function freePort() {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.on('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const { port } = server.address();
            server.close((err) => (err ? reject(err) : resolve(port)));
        });
    });
}

// /proc/net/tcp prints an IPv4 listen address as a little-endian hex word.
function ipv4FromProc(hex) {
    const bytes = Buffer.from(hex, 'hex');
    return [bytes[3], bytes[2], bytes[1], bytes[0]].join('.');
}

function listeningAddresses(pid, port) {
    const portHex = port.toString(16).toUpperCase().padStart(4, '0');
    const found = [];
    for (const file of ['tcp', 'tcp6']) {
        const text = fs.readFileSync(`/proc/${pid}/net/${file}`, 'utf8');
        for (const line of text.split('\n').slice(1)) {
            const cols = line.trim().split(/\s+/);
            if (cols.length < 4) {
                continue;
            }
            const [addr, listedPort] = cols[1].split(':');
            // 0A is TCP_LISTEN. Other states on this port are not the bind.
            if (!listedPort || listedPort.toUpperCase() !== portHex || cols[3] !== '0A') {
                continue;
            }
            found.push(file === 'tcp' ? ipv4FromProc(addr) : `${file}:${addr}`);
        }
    }
    return found;
}

function waitForHttp(port, child, output) {
    const deadline = Date.now() + 5000;
    return new Promise((resolve, reject) => {
        const tryOnce = () => {
            if (child.exitCode !== null || child.signalCode !== null) {
                reject(new Error(`server exited before listening\n${output()}`));
                return;
            }
            const req = http.get({ host: '127.0.0.1', port, path: '/' }, (res) => {
                res.resume();
                resolve(res.statusCode);
            });
            req.on('error', () => {
                if (Date.now() > deadline) {
                    reject(new Error(`server did not accept HTTP on 127.0.0.1:${port}\n${output()}`));
                    return;
                }
                setTimeout(tryOnce, 40);
            });
        };
        tryOnce();
    });
}

function clientAddress(app, socketAddress, forwardedFor) {
    const req = Object.create(app.request);
    req.headers = { 'x-forwarded-for': forwardedFor };
    req.socket = { remoteAddress: socketAddress };
    return req.ip;
}

describe('loopback listen and trust proxy', () => {
    const tempDirs = [];

    after(() => {
        for (const dir of tempDirs) {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('listens on 127.0.0.1 and no other address', async () => {
        const port = await freePort();
        const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bountywell-listen-'));
        tempDirs.push(dataDir);
        let stdout = '';
        let stderr = '';
        const child = spawn(process.execPath, ['server.js'], {
            cwd: root,
            env: {
                ...process.env,
                PORT: String(port),
                BOUNTYWELL_DB_PATH: path.join(dataDir, 'daily_dozen.db'),
                JWT_SECRET: 'loopback-listen-test',
            },
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        child.stdout.on('data', (chunk) => {
            stdout += chunk;
        });
        child.stderr.on('data', (chunk) => {
            stderr += chunk;
        });
        const output = () => `stdout:\n${stdout}\nstderr:\n${stderr}`;

        try {
            const status = await waitForHttp(port, child, output);
            assert.equal(status, 200);
            assert.deepEqual(listeningAddresses(child.pid, port), ['127.0.0.1']);
        } finally {
            if (child.exitCode === null && child.signalCode === null) {
                child.kill('SIGTERM');
            }
            await new Promise((resolve) => {
                if (child.exitCode !== null || child.signalCode !== null) {
                    resolve();
                    return;
                }
                child.once('exit', () => resolve());
            });
        }
    });

    it('trusts a forwarded client only from a loopback peer', () => {
        const app = require('../server');
        assert.equal(app.get('trust proxy'), 'loopback');

        // Apache connects from 127.0.0.1 and appends the browser address.
        assert.equal(clientAddress(app, '127.0.0.1', '198.51.100.4'), '198.51.100.4');
        assert.equal(clientAddress(app, '::1', '198.51.100.4'), '198.51.100.4');

        // A direct connection must not choose its own client address.
        assert.equal(clientAddress(app, '203.0.113.9', '198.51.100.4'), '203.0.113.9');
        assert.equal(clientAddress(app, '10.1.2.3', '198.51.100.4'), '10.1.2.3');
    });
});
