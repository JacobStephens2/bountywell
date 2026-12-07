import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

export function runInTimeZone(timeZone, source) {
    const result = spawnSync(process.execPath, ['--input-type=module', '-'], {
        env: { ...process.env, TZ: timeZone },
        encoding: 'utf8',
        timeout: 3000,
        input: `import assert from 'node:assert/strict';\n${source}`,
    });

    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
}
