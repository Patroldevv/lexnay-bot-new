import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { EventEmitter } from 'node:events';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadEvents } from '../src/loaders/eventLoader.ts';
import { logger } from '../src/utils/logger.ts';
const directory = mkdtempSync(join(tmpdir(), 'lexnay-events-'));
after(() => rmSync(directory, { recursive: true, force: true }));
for (const once of [false, true]) {
  test(`event loader contains synchronous and asynchronous failures (once=${once})`, async () => {
    writeFileSync(join(directory, 'failure.js'), `export default { name: 'probe', once: ${once}, execute(client) { return client.probe(); } };`);
    const client = new EventEmitter();
    // Different URLs avoid import caching between fixtures.
    const fixtureDir = mkdtempSync(join(directory, 'fixture-'));
    writeFileSync(join(fixtureDir, 'event.mjs.js'), `export default { name: 'probe', once: ${once}, execute(client) { return client.probe(); } };`);
    const original = logger.error;
    const errors = [];
    logger.error = (...args) => errors.push(args);
    try {
      for (const asyncFailure of [false, true]) {
        client.removeAllListeners();
        client.probe = () => { if (asyncFailure) return Promise.reject(new Error('probe failed')); throw new Error('probe failed'); };
        await loadEvents(client, fixtureDir);
        await assert.doesNotReject(async () => { await client.rawListeners('probe')[0](); });
      }
      assert.equal(errors.length, 2);
      assert.match(errors[0][0], /probe/);
    } finally { logger.error = original; }
  });
}
