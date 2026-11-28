import * as assert from 'node:assert';
import * as vscode from 'vscode';

suite('AI Sandbox smoke', () => {
  test('extension activates', async () => {
    const ext = vscode.extensions.getExtension('ahmadteeb.ai-sandbox');
    assert.ok(ext, 'extension present');
    await ext.activate();
    assert.ok(ext.isActive);
  });

  test('contributes its commands', async () => {
    const all = await vscode.commands.getCommands(true);
    for (const c of [
      'aiSandbox.newSandbox',
      'aiSandbox.openInEditor',
      'aiSandbox.openTerminal',
      'aiSandbox.openDashboard',
      'aiSandbox.checkDocker',
    ])
      assert.ok(all.includes(c), `${c} registered`);
  });

  test('settings have defaults', () => {
    const cfg = vscode.workspace.getConfiguration('aiSandbox');
    assert.strictEqual(cfg.get('openMode'), 'auto');
    assert.strictEqual(cfg.get('dockerPath'), 'docker');
    assert.strictEqual(cfg.get('showUnsandboxedWarning'), true);
  });

  test('check docker command runs without throwing', async () => {
    await vscode.commands.executeCommand('aiSandbox.checkDocker');
  });
});
