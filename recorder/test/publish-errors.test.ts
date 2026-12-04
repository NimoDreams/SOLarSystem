import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { describeError, failureStreak } from '../src/publish/errors.js';

const ARN = 'arn:aws:sts::ACCT-ID:assumed-role/Role/i-0abc1234567890def';

function sdkError(): Error {
  const e = new Error(`User: ${ARN} is not authorized to perform s3:PutObject on arn:aws:s3:::some-bucket/data/v1/system.json`);
  e.name = 'AccessDenied';
  Object.assign(e, { $metadata: { httpStatusCode: 403 } });
  return e;
}

describe('describeError', () => {
  it('names an SDK error and its status, never its message', () => {
    const d = describeError(sdkError());
    expect(d).toBe('AccessDenied (403)');
    expect(d).not.toContain('arn:');
    expect(d).not.toContain('ACCT-ID');
  });
  it('an SDK error without a status is still only its name', () => {
    const e = new Error(`bucket some-bucket in ${ARN}`);
    e.name = 'TimeoutError';
    Object.assign(e, { $metadata: {} });
    expect(describeError(e)).toBe('TimeoutError');
  });
  it('a file system error shows its code, not the path in its message', () => {
    const e = Object.assign(new Error("EACCES: permission denied, open '/srv/private/out/data/v1/meta.json'"), { code: 'EACCES' });
    expect(describeError(e)).toBe('Error EACCES');
  });
  it('a SqliteError keeps its name, code and message; an AWS error does not', () => {
    const db = new Database(':memory:');
    let err: unknown;
    try {
      db.prepare('SELECT * FROM no_such_table').all();
    } catch (e) {
      err = e;
    } finally {
      db.close();
    }
    expect((err as Error).name).toBe('SqliteError');
    expect(describeError(err)).toBe('SqliteError SQLITE_ERROR: no such table: no_such_table');
    expect(describeError(sdkError())).toBe('AccessDenied (403)');
  });
  it('keeps the message of an error this code wrote, and describes non-errors', () => {
    expect(describeError(new Error('refusing a key outside the publish folder'))).toBe('refusing a key outside the publish folder');
    expect(describeError('plain')).toBe('plain');
  });
});

describe('failureStreak', () => {
  it('reaches the limit only after that many failures in a row, and a success resets it', () => {
    const s = failureStreak(3);
    expect([s.fail(), s.fail()]).toEqual([false, false]);
    s.ok();
    expect([s.fail(), s.fail(), s.fail()]).toEqual([false, false, true]);
  });
});
