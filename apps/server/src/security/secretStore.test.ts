import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SecretStore, type SecretProtector } from './secretStore.js';

function createMemoryProtector(failUnprotect = false): SecretProtector {
  return {
    backend: 'test-memory',
    protect(data: Buffer): Buffer {
      return Buffer.from(data.toString('base64'), 'utf8');
    },
    unprotect(data: Buffer): Buffer {
      if (failUnprotect) throw new Error('DPAPI unavailable');
      return Buffer.from(data.toString('utf8'), 'base64');
    },
  };
}

describe('SecretStore (AES-256-GCM + DPAPI abstraction)', () => {
  it('round-trips secrets cleanly separated from SQLite and masks missing/reentry states', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'novel-studio-sec-'));
    try {
      const secretsFile = path.join(tmpDir, 'secrets.enc.json');
      const masterKeyFile = path.join(tmpDir, 'master.key');
      const store = new SecretStore(secretsFile, masterKeyFile, createMemoryProtector());

      expect(store.getStatus(null, true)).toBe('missing');
      expect(store.getStatus(null, false)).toBe('not_required');

      store.setSecret('ref-1', 'sk-test-secret-value-1234');
      expect(store.getSecret('ref-1')).toBe('sk-test-secret-value-1234');
      expect(store.getStatus('ref-1', true)).toBe('configured');

      const rawJson = fs.readFileSync(secretsFile, 'utf8');
      expect(rawJson).not.toContain('sk-test-secret-value-1234');

      const brokenStore = new SecretStore(secretsFile, masterKeyFile, createMemoryProtector(true));
      expect(brokenStore.isMasterKeyReady).toBe(false);
      expect(brokenStore.getStatus('ref-1', true)).toBe('needs_reentry');
      expect(brokenStore.getSecret('ref-1')).toBeNull();

      store.deleteSecret('ref-1');
      expect(store.getSecret('ref-1')).toBeNull();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
