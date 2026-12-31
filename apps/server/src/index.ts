import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from './app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');
const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(repoRoot, 'data');
const staticDistDir = path.join(repoRoot, 'apps', 'web', 'dist');
const port = Number(process.env.PORT ?? 4310);
const host = '127.0.0.1';

async function main(): Promise<void> {
  const ctx = await createServer({
    dataDir,
    staticDistDir: fs.existsSync(staticDistDir) ? staticDistDir : undefined,
    enableFileLogs: process.env.NODE_ENV === 'production',
    allowRemoteShutdown: true,
  });

  const shutdown = async () => {
    await ctx.app.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());

  await ctx.app.listen({ host, port });
  console.log(`novel-studio server listening at http://${host}:${port}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
