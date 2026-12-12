import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { purgeDevice } from './deviceCleanup.ts';
describe('purgeDevice', () => {
  it('remove a chave mesmo se o banco falhar', async () => {
    const calls: string[] = [];
    const complete = await purgeDevice({
      markPending: async (pending) => {
        calls.push(pending ? 'mark' : 'unmark');
      },
      deleteCredentials: async () => {
        calls.push('credentials');
      },
      clearDatabase: async () => {
        calls.push('database');
        throw new Error('db');
      },
      deleteLocalKey: async () => {
        calls.push('key');
      },
    });
    assert.equal(complete, false);
    assert.deepEqual(calls, ['mark', 'credentials', 'database', 'key']);
  });

  it('remove todos os dados mesmo quando a gravação do marcador falha', async () => {
    const calls: string[] = [];
    const complete = await purgeDevice({
      markPending: async (pending) => {
        calls.push(pending ? 'mark' : 'unmark');
        if (pending) throw new Error('write');
      },
      deleteCredentials: async () => {
        calls.push('credentials');
      },
      clearDatabase: async () => {
        calls.push('database');
      },
      deleteLocalKey: async () => {
        calls.push('key');
      },
    });
    assert.equal(complete, true);
    assert.deepEqual(calls, ['mark', 'credentials', 'database', 'key', 'unmark']);
  });

  it('repete a gravação do marcador se a exclusão ficou incompleta', async () => {
    let markerAttempts = 0;
    const complete = await purgeDevice({
      markPending: async (pending) => {
        assert.equal(pending, true);
        if (++markerAttempts === 1) throw new Error('write');
      },
      deleteCredentials: async () => {
        throw new Error('delete');
      },
      clearDatabase: async () => {},
      deleteLocalKey: async () => {},
    });
    assert.equal(complete, false);
    assert.equal(markerAttempts, 2);
  });
});
