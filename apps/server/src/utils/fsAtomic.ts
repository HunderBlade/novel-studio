import fs from 'node:fs';
import path from 'node:path';

export function ensureDir(dirPath: string): void {
  fs.mkdirSync(dirPath, { recursive: true });
}

export function atomicWriteFileSync(filePath: string, data: string | Buffer): void {
  ensureDir(path.dirname(filePath));
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  const fd = fs.openSync(tmpPath, 'w');
  try {
    if (typeof data === 'string') {
      fs.writeFileSync(fd, data, { encoding: 'utf8' });
    } else {
      fs.writeFileSync(fd, data);
    }
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmpPath, filePath);
}

export function atomicReplaceFileSync(tmpPath: string, targetPath: string): void {
  ensureDir(path.dirname(targetPath));
  fs.renameSync(tmpPath, targetPath);
}

export function safeUnlinkSync(filePath: string): void {
  try {
    fs.unlinkSync(filePath);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT') throw err;
  }
}

export function sweepOldFiles(dirPath: string, maxAgeMs: number): number {
  if (!fs.existsSync(dirPath)) return 0;
  let removed = 0;
  const now = Date.now();
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isFile()) {
      try {
        const stat = fs.statSync(fullPath);
        if (now - stat.mtimeMs > maxAgeMs) {
          fs.unlinkSync(fullPath);
          removed++;
        }
      } catch {
      }
    }
  }
  return removed;
}
