// Minimal tests for the audit-anchor path: the report hash format and the
// RegisterData payload that carries it. Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import * as ccd from '@concordium/web-sdk';

const sha256hex = (s) => crypto.createHash('sha256').update(s).digest('hex');

test('report hash is a 64-char lowercase hex SHA-256 digest', () => {
    const report = '# ProofSight analysis: sample report\n- Mean: 186.0000\n';
    const h = sha256hex(report);
    assert.match(h, /^[0-9a-f]{64}$/);
    assert.equal(h, sha256hex(report), 'hash is deterministic');
    assert.notEqual(h, sha256hex(report + ' '), 'any change to the report changes the hash');
});

test('RegisterData payload decodes back to the report hash', () => {
    const h = sha256hex('sample report');
    const blob = new ccd.DataBlob(h); // same call as src/server.mjs and scripts/anchor-audit.mjs
    assert.equal(Buffer.from(blob.data).toString('utf8'), h);
});

test('on-chain payload of an audit anchor decodes to a 64-char hex digest', () => {
    // "Data Registered" field of tx 797de830... as shown by ccdexplorer (hex of the ASCII digest)
    const onChain = '63616561633832616163656165646434373230626637313335333936316536366433613966666632643366666439396537656332353730363964353962353431';
    const digest = Buffer.from(onChain, 'hex').toString('utf8');
    assert.match(digest, /^[0-9a-f]{64}$/);
});
