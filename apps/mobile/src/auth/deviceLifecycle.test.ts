import assert from 'node:assert/strict';
import { it } from 'node:test';
import { DeviceChangedError, DeviceLifecycle } from './deviceLifecycle.ts';

it('ignora uma gravação do pareamento anterior que terminou depois da saída', async () => {
  const lifecycle = new DeviceLifecycle();
  const beforeLogout = lifecycle.commit(lifecycle.current);
  const cleared = lifecycle.commit(lifecycle.advance());
  await cleared(async () => undefined);
  await assert.rejects(
    beforeLogout(async () => {
      assert.fail('A gravação antiga não deve iniciar.');
    }),
    DeviceChangedError,
  );
});

it('espera gravação em curso antes de excluir os dados do aparelho', async () => {
  const lifecycle = new DeviceLifecycle();
  const order: string[] = [];
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const old = lifecycle.commit(lifecycle.current)(async () => {
    started.resolve();
    await release.promise;
    order.push('gravação antiga');
  });
  const discarded = assert.rejects(old, DeviceChangedError);
  await started.promise;
  const reset = lifecycle.commit(lifecycle.advance())(async () => {
    order.push('limpeza');
  });
  release.resolve();
  await discarded;
  await reset;
  assert.deepEqual(order, ['gravação antiga', 'limpeza']);
});
