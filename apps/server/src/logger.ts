import fs from 'node:fs';
import path from 'node:path';
import pino, { type Logger } from 'pino';
import { ensureDir } from './utils/fsAtomic.js';

const MAX_LOG_SIZE = 5 * 1024 * 1024;
const MAX_LOG_FILES = 5;

export function rotateLogIfNeeded(logFile: string): void {
  if (!fs.existsSync(logFile)) return;
  const stat = fs.statSync(logFile);
  if (stat.size < MAX_LOG_SIZE) return;
  for (let i = MAX_LOG_FILES - 1; i >= 1; i--) {
    const src = i === 1 ? logFile : `${logFile}.${i - 1}`;
    const dst = `${logFile}.${i}`;
    if (fs.existsSync(src)) {
      if (fs.existsSync(dst)) fs.unlinkSync(dst);
      fs.renameSync(src, dst);
    }
  }
}

export function createAppLogger(logsDir?: string): Logger {
  const redact = {
    paths: [
      '*.apiKey',
      '*.api_key',
      '*.secret',
      '*.masterKey',
      'req.headers.authorization',
      'req.headers["x-api-key"]',
      'req.headers["x-goog-api-key"]',
      'headers.authorization',
      'headers["x-api-key"]',
      'headers["x-goog-api-key"]',
    ],
    censor: '[REDACTED]',
  };

  if (!logsDir) {
    return pino({
      level: process.env.LOG_LEVEL ?? 'info',
      redact,
    });
  }

  ensureDir(logsDir);
  const logFile = path.join(logsDir, 'server.log');
  rotateLogIfNeeded(logFile);
  const destination = pino.destination({ dest: logFile, sync: false });

  return pino(
    {
      level: process.env.LOG_LEVEL ?? 'info',
      redact,
    },
    destination,
  );
}
