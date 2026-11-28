import * as assert from 'node:assert';
import * as vscode from 'vscode';

suite('AI Sandbox smoke', () => {
  test('extension activates', async () => {
    const ext = vscode.extensions.getExtension('ahmadteeb.ai-sandbox');
    assert.ok(ext, 'extension present');
    await ext.activate();
    assert.ok(ext.isActive);
  });
});
