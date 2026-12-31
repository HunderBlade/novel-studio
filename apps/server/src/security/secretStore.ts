import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import type { SecretStatus } from '@novel-studio/shared';
import { atomicWriteFileSync, ensureDir } from '../utils/fsAtomic.js';

interface EncryptedSecretEntry {
  v: 1;
  alg: 'aes-256-gcm';
  iv: string;
  tag: string;
  ciphertext: string;
}

interface SecretsFile {
  v: 1;
  entries: Record<string, EncryptedSecretEntry>;
}

export interface SecretProtector {
  readonly backend: 'dpapi-addon' | 'dpapi-powershell' | 'test-memory';
  protect(data: Buffer): Buffer;
  unprotect(data: Buffer): Buffer;
}

const DPAPI_ENTROPY = Buffer.from('novel-studio-byok-v1', 'utf8');

function createPowerShellProtector(): SecretProtector {
  const entropyB64 = DPAPI_ENTROPY.toString('base64');
  const runPs = (script: string, inputB64: string): Buffer => {
    const res = spawnSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      {
        input: inputB64,
        encoding: 'utf8',
        windowsHide: true,
        timeout: 15000,
      },
    );
    if (res.status !== 0 || !res.stdout) {
      throw new Error(`DPAPI PowerShell failed: ${res.stderr?.trim() || 'unknown error'}`);
    }
    return Buffer.from(res.stdout.trim(), 'base64');
  };

  return {
    backend: 'dpapi-powershell',
    protect(data: Buffer): Buffer {
      const script =
        `Add-Type -AssemblyName System.Security; ` +
        `$b = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); ` +
        `$e = [Convert]::FromBase64String('${entropyB64}'); ` +
        `$out = [System.Security.Cryptography.ProtectedData]::Protect($b, $e, [System.Security.Cryptography.DataProtectionScope]::CurrentUser); ` +
        `[Console]::Out.Write([Convert]::ToBase64String($out))`;
      return runPs(script, data.toString('base64'));
    },
    unprotect(data: Buffer): Buffer {
      const script =
        `Add-Type -AssemblyName System.Security; ` +
        `$b = [Convert]::FromBase64String([Convert]::ToString([Console]::In.ReadToEnd().Trim())); ` +
        `$e = [Convert]::FromBase64String('${entropyB64}'); ` +
        `$out = [System.Security.Cryptography.ProtectedData]::Unprotect($b, $e, [System.Security.Cryptography.DataProtectionScope]::CurrentUser); ` +
        `[Console]::Out.Write([Convert]::ToBase64String($out))`;
      return runPs(script, data.toString('base64'));
    },
  };
}

export function createWindowsDpapiProtector(): SecretProtector {
  try {
    const req = createRequire(import.meta.url);
    const mod = req('@primno/dpapi') as {
      isPlatformSupported?: boolean;
      Dpapi?: {
        protectData(data: Uint8Array, optionalEntropy: Uint8Array | null, scope: string): Uint8Array;
        unprotectData(data: Uint8Array, optionalEntropy: Uint8Array | null, scope: string): Uint8Array;
      };
    };
    if (mod?.isPlatformSupported !== false && mod?.Dpapi) {
      const dpapi = mod.Dpapi;
      return {
        backend: 'dpapi-addon',
        protect(data: Buffer): Buffer {
          return Buffer.from(dpapi.protectData(data, DPAPI_ENTROPY, 'CurrentUser'));
        },
        unprotect(data: Buffer): Buffer {
          return Buffer.from(dpapi.unprotectData(data, DPAPI_ENTROPY, 'CurrentUser'));
        },
      };
    }
  } catch {
  }
  return createPowerShellProtector();
}

export class SecretStore {
  private masterKey: Buffer | null = null;
  private unsealFailed = false;
  private readonly protector: SecretProtector;

  constructor(
    private readonly secretsFilePath: string,
    private readonly masterKeyPath: string,
    protector?: SecretProtector,
  ) {
    this.protector = protector ?? createWindowsDpapiProtector();
    this.tryLoadMasterKey();
  }

  get backend(): SecretProtector['backend'] {
    return this.protector.backend;
  }

  get isMasterKeyReady(): boolean {
    return this.masterKey !== null;
  }

  private tryLoadMasterKey(): void {
    if (!fs.existsSync(this.masterKeyPath)) {
      this.masterKey = null;
      this.unsealFailed = false;
      return;
    }
    try {
      const wrapped = fs.readFileSync(this.masterKeyPath);
      const unsealed = this.protector.unprotect(wrapped);
      if (unsealed.length !== 32) {
        throw new Error('Invalid master key length');
      }
      this.masterKey = unsealed;
      this.unsealFailed = false;
    } catch {
      this.masterKey = null;
      this.unsealFailed = true;
    }
  }

  private ensureMasterKeyForWrite(): Buffer {
    if (this.masterKey) return this.masterKey;
    const newKey = crypto.randomBytes(32);
    const wrapped = this.protector.protect(newKey);
    ensureDir(path.dirname(this.masterKeyPath));
    atomicWriteFileSync(this.masterKeyPath, wrapped);
    this.masterKey = newKey;
    this.unsealFailed = false;
    return newKey;
  }

  private readSecretsFile(): SecretsFile {
    if (!fs.existsSync(this.secretsFilePath)) {
      return { v: 1, entries: {} };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.secretsFilePath, 'utf8')) as SecretsFile;
      if (parsed && parsed.v === 1 && typeof parsed.entries === 'object' && parsed.entries) {
        return parsed;
      }
    } catch {
    }
    return { v: 1, entries: {} };
  }

  private writeSecretsFile(file: SecretsFile): void {
    atomicWriteFileSync(this.secretsFilePath, JSON.stringify(file, null, 2));
  }

  setSecret(secretRef: string, rawSecret: string): void {
    const key = this.ensureMasterKeyForWrite();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([cipher.update(rawSecret, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    const file = this.readSecretsFile();
    if (this.unsealFailed) {
      file.entries = {};
    }
    file.entries[secretRef] = {
      v: 1,
      alg: 'aes-256-gcm',
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      ciphertext: ciphertext.toString('base64'),
    };
    this.writeSecretsFile(file);
  }

  getSecret(secretRef: string): string | null {
    if (!this.masterKey) return null;
    const file = this.readSecretsFile();
    const entry = file.entries[secretRef];
    if (!entry) return null;
    try {
      const iv = Buffer.from(entry.iv, 'base64');
      const tag = Buffer.from(entry.tag, 'base64');
      const ciphertext = Buffer.from(entry.ciphertext, 'base64');
      const decipher = crypto.createDecipheriv('aes-256-gcm', this.masterKey, iv);
      decipher.setAuthTag(tag);
      const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      return plaintext.toString('utf8');
    } catch {
      return null;
    }
  }

  deleteSecret(secretRef: string): void {
    const file = this.readSecretsFile();
    if (secretRef in file.entries) {
      delete file.entries[secretRef];
      this.writeSecretsFile(file);
    }
  }

  getStatus(secretRef: string | null | undefined, required: boolean): SecretStatus {
    if (!secretRef) {
      return required ? 'missing' : 'not_required';
    }
    const file = this.readSecretsFile();
    if (!(secretRef in file.entries)) {
      return required ? 'missing' : 'not_required';
    }
    if (!this.masterKey || this.unsealFailed) {
      return 'needs_reentry';
    }
    const value = this.getSecret(secretRef);
    return value !== null ? 'configured' : 'needs_reentry';
  }
}
