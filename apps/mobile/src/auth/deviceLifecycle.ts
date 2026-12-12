export type DeviceCommit = <T>(work: () => Promise<T>) => Promise<T>;

export class DeviceChangedError extends Error {
  constructor() {
    super('O dispositivo ativo mudou durante a operação.');
  }
}

/** Serializa as gravações locais e invalida o trabalho do pareamento anterior ao sair. */
export class DeviceLifecycle {
  private generation = 0;
  private tail: Promise<unknown> = Promise.resolve();

  get current() {
    return this.generation;
  }

  advance() {
    return ++this.generation;
  }

  commit(generation: number): DeviceCommit {
    return (work) => {
      const pending = this.tail.then(async () => {
        if (generation !== this.generation) throw new DeviceChangedError();
        const result = await work();
        if (generation !== this.generation) throw new DeviceChangedError();
        return result;
      });
      this.tail = pending.catch(() => undefined);
      return pending;
    };
  }
}
