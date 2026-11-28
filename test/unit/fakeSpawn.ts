import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { SpawnFn } from '../../src/docker/cli';

export interface FakeResponse {
  stdout?: string;
  stderr?: string;
  code?: number;
  error?: NodeJS.ErrnoException;
  /** keep running until killed */
  hang?: boolean;
}

/** Fake spawn: responder decides output per argv. Records every call. */
export function fakeSpawn(responder: (args: string[]) => FakeResponse) {
  const calls: string[][] = [];
  const fn: SpawnFn = (_cmd, args) => {
    calls.push(args);
    const r = responder(args);
    const child = new EventEmitter() as EventEmitter & Record<string, unknown>;
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    Object.assign(child, { stdout, stderr, stdin: new PassThrough() });
    let killed = false;
    child.kill = () => {
      killed = true;
      setImmediate(() => child.emit('close', null));
      return true;
    };
    setImmediate(() => {
      if (r.error) {
        child.emit('error', r.error);
        return;
      }
      if (r.stdout) stdout.write(r.stdout);
      if (r.stderr) stderr.write(r.stderr);
      if (!r.hang) setImmediate(() => !killed && child.emit('close', r.code ?? 0));
    });
    return child as never;
  };
  return { fn, calls };
}

export function token() {
  const listeners: (() => void)[] = [];
  return {
    isCancellationRequested: false,
    onCancellationRequested(l: () => void) {
      listeners.push(l);
      return { dispose() {} };
    },
    cancel() {
      this.isCancellationRequested = true;
      listeners.forEach((l) => l());
    },
  };
}
