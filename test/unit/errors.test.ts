import { describe, expect, it } from 'vitest';
import { Cancelled, CommandFailed, DaemonDown, DockerNotFound, PermissionDenied } from '../../src/docker/cli';
import { describeError } from '../../src/ui/errors';

describe('friendly errors', () => {
  it('cancellation is silent', () => expect(describeError(new Cancelled('x'))).toBeUndefined());
  it.each([
    [new DockerNotFound('x'), /not installed/, 'aiSandbox.installDocker'],
    [new DaemonDown('x'), /not running/, 'aiSandbox.startDocker'],
    [new PermissionDenied('x'), /docker|Docker/, 'aiSandbox.checkDocker'],
    [new CommandFailed('x', 'write /var/lib: no space left on device', 1), /disk space/, undefined],
    [
      new CommandFailed('x', 'Bind for 127.0.0.1:3000 failed: port is already allocated', 1),
      /port/,
      'aiSandbox.edit',
    ],
    [
      new CommandFailed('x', 'Temporary failure resolving archive.ubuntu.com', 1),
      /Network problem/,
      'aiSandbox.refresh',
    ],
    [
      new CommandFailed('x', 'Error: No such container: ai-sandbox-x', 1),
      /no longer exists/,
      'aiSandbox.refresh',
    ],
    [new Error('boom'), /boom/, 'aiSandbox.showOutput'],
  ])('%s → message + action', (err, msg, action) => {
    const f = describeError(err)!;
    expect(f.message).toMatch(msg);
    if (action) expect(f.actions.map((a) => a.command)).toContain(action);
  });
  it('every non-trivial error offers at least one action or explanation', () => {
    for (const e of [new DockerNotFound('x'), new DaemonDown('x'), new PermissionDenied('x'), new Error('x')])
      expect(describeError(e)!.actions.length).toBeGreaterThan(0);
  });
});
