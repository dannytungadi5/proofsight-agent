// End-to-end test of the seller's x402 flow without network, keys or CCD.
// It starts src/server.mjs with throwaway fixtures (random seed, fake accounts)
// and a stub facilitator, then checks each branch of POST /analyze.
// Run with: npm test
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

const SERVER_PORT = 3917;
const FACILITATOR_PORT = 8917;
const base = `http://127.0.0.1:${SERVER_PORT}`;
let home, server, facilitator;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const header = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64');

before(async () => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'proofsight-test-'));
    fs.mkdirSync(path.join(home, 'secrets'));
    fs.mkdirSync(path.join(home, 'out'));
    fs.writeFileSync(path.join(home, 'secrets', 'seed.hex'), crypto.randomBytes(64).toString('hex'));
    const acct = (address) => JSON.stringify({ address, identityIndex: 0, credNumber: 0 });
    fs.writeFileSync(path.join(home, 'out', 'account.json'), acct('3TestSellerAddress'));
    fs.writeFileSync(path.join(home, 'out', 'account-facilitator.json'), acct('3TestFacilitatorAddress'));

    // Stub facilitator: rejects every payment as invalid.
    facilitator = http.createServer((req, res) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ isValid: false, invalidReason: 'stub: invalid_signature' }));
    });
    await new Promise((r) => facilitator.listen(FACILITATOR_PORT, '127.0.0.1', r));

    server = spawn(process.execPath, ['src/server.mjs'], {
        env: { ...process.env, PROOFSIGHT_HOME: home, PORT: String(SERVER_PORT), FACILITATOR_URL: `http://127.0.0.1:${FACILITATOR_PORT}` },
        stdio: ['ignore', 'pipe', 'inherit'],
    });
    for (let i = 0; i < 50; i++) {
        try { await fetch(`${base}/api/audit`); return; } catch { await sleep(200); }
    }
    throw new Error('seller server did not start');
});

after(() => {
    server?.kill();
    facilitator?.close();
    if (home) fs.rmSync(home, { recursive: true, force: true });
});

test('POST /analyze without payment returns 402 with x402 requirements', async () => {
    const r = await fetch(`${base}/analyze`, { method: 'POST', body: '{}' });
    assert.equal(r.status, 402);
    const j = await r.json();
    assert.equal(j.x402Version, 2);
    const req = j.accepts[0];
    assert.equal(req.scheme, 'exact');
    assert.equal(req.amount, '1000000'); // 1 CCD in microCCD
    assert.equal(req.asset, 'CCD');
    assert.equal(req.payTo, '3TestSellerAddress');
    assert.equal(req.extra.feePayer, '3TestFacilitatorAddress');
    assert.match(req.network, /^ccd:/);
});

test('a payment header that is not base64 JSON is rejected with 402', async () => {
    const r = await fetch(`${base}/analyze`, { method: 'POST', headers: { 'payment-signature': '%%%not-base64-json%%%' }, body: '{}' });
    assert.equal(r.status, 402);
    const j = await r.json();
    assert.match(j.error, /invalid payment header/);
});

test('a payment the facilitator rejects gets 402 and no report', async () => {
    const r = await fetch(`${base}/analyze`, {
        method: 'POST',
        headers: { 'payment-signature': header({ payload: { fake: true } }) },
        body: '{}',
    });
    assert.equal(r.status, 402);
    const j = await r.json();
    assert.match(j.error, /payment verification failed: stub: invalid_signature/);
    assert.equal(j.report, undefined);
});

test('the audit log stays empty after rejected payments', async () => {
    const r = await fetch(`${base}/api/audit`);
    assert.deepEqual(await r.json(), []);
});

test('GET /.well-known/agent-card.json serves the seller card with the badge', async () => {
    const r = await fetch(`${base}/.well-known/agent-card.json`);
    assert.equal(r.status, 200);
    assert.match(JSON.stringify(await r.json()), /JyP9XuZ1MiqWZV82gCRTo/);
});

test('unknown routes return 404', async () => {
    const r = await fetch(`${base}/nope`);
    assert.equal(r.status, 404);
});
