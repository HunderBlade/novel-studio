import { describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { AntigravityCliProvider, type SpawnFn } from './antigravityCli.js';
import { AnthropicProvider } from './anthropic.js';
import { GeminiProvider } from './gemini.js';
import { OpenAICompatibleProvider } from './openaiCompat.js';
import { ProviderError } from './errors.js';

function createFakeSpawn(handler: (args: string[], stdinText: string, proc: {
  stdout: PassThrough;
  stderr: PassThrough;
  close: (code: number) => void;
}) => void): { spawnFn: SpawnFn; capturedArgs: string[][] } {
  const capturedArgs: string[][] = [];
  const spawnFn: SpawnFn = (_cmd, args) => {
    capturedArgs.push(args);
    const emitter = new EventEmitter() as EventEmitter & {
      pid: number;
      stdin: PassThrough;
      stdout: PassThrough;
      stderr: PassThrough;
      kill: () => boolean;
    };
    emitter.pid = 999999;
    emitter.stdin = new PassThrough();
    emitter.stdout = new PassThrough();
    emitter.stderr = new PassThrough();
    emitter.kill = () => true;

    const chunks: Buffer[] = [];
    emitter.stdin.on('data', (c: Buffer) => chunks.push(c));
    const close = (code: number) => {
      emitter.stdout.end();
      emitter.stderr.end();
      emitter.emit('close', code);
    };
    emitter.stdin.on('finish', () => {
      handler(args, Buffer.concat(chunks).toString('utf8'), {
        stdout: emitter.stdout,
        stderr: emitter.stderr,
        close,
      });
    });

    if (args.includes('--version') || args.includes('models')) {
      setTimeout(() => {
        handler(args, '', { stdout: emitter.stdout, stderr: emitter.stderr, close });
      }, 5);
    }

    return emitter as unknown as ReturnType<SpawnFn>;
  };
  return { spawnFn, capturedArgs };
}

function makeSseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(encoder.encode(c));
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

describe('AI Providers contract tests', () => {
  it('agy_cli omits -p, handles UTF-8 split chunks, structured output, and cleans schema temp file', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'novel-studio-agy-'));
    try {
      const { spawnFn, capturedArgs } = createFakeSpawn((args, stdinText, proc) => {
        if (args.includes('--version')) {
          proc.stdout.write('1.6.4\n');
          proc.close(0);
          return;
        }
        if (args.includes('models')) {
          proc.stdout.write('Fetching available models...\ngemini-4-neon-low\tGemini Neon (Low)\n');
          proc.close(0);
          return;
        }
        expect(args).not.toContain('-p');
        expect(stdinText).toContain('Xin chào 你好');

        const line1 = JSON.stringify({ event: 'step_update', step_update: { step_type: 'agent_response', state: 'ACTIVE', text_delta: 'Xin ' } }) + '\n';
        const line2 = JSON.stringify({ event: 'step_update', step_update: { step_type: 'agent_response', state: 'DONE', text_delta: 'chào!' } }) + '\n';
        const resLine = JSON.stringify({
          event: 'result',
          result: {
            status: 'SUCCESS',
            response: 'Xin chào!',
            structured_output: args.includes('--json-schema') ? { greeting: 'Xin chào', count: 2 } : undefined,
            usage: { input_tokens: 100, output_tokens: 10, total_tokens: 110 },
          },
        }) + '\n';
        const buf = Buffer.from(line1 + line2 + resLine, 'utf8');
        proc.stdout.write(buf.subarray(0, 15));
        proc.stdout.write(buf.subarray(15));
        proc.close(0);
      });

      const provider = new AntigravityCliProvider({
        configId: 'agy-1',
        binaryPath: process.execPath,
        tmpDir,
        spawnFn,
      });

      const health = await provider.healthCheck();
      expect(health.status).toBe('ok');

      const models = await provider.listModels();
      expect(models).toEqual([{ id: 'gemini-4-neon-low', displayName: 'Gemini Neon (Low)' }]);

      const deltas: string[] = [];
      const streamRes = await provider.streamText(
        { systemPrompt: 'sys', userPrompt: 'Xin chào 你好', model: 'gemini-4-neon-low' },
        (d) => deltas.push(d),
      );
      expect(streamRes.text).toBe('Xin chào!');
      expect(deltas.join('')).toBe('Xin chào!');

      const structured = await provider.generateStructured(
        {
          systemPrompt: 'sys',
          userPrompt: 'Xin chào 你好',
          model: 'gemini-4-neon-low',
          schemaName: 'greet',
          jsonSchema: { type: 'object' },
        },
        z.object({ greeting: z.string(), count: z.number() }),
      );
      expect(structured.data).toEqual({ greeting: 'Xin chào', count: 2 });

      const leftover = fs.readdirSync(tmpDir).filter((f) => f.startsWith('agy-schema-'));
      expect(leftover).toEqual([]);
      expect(capturedArgs.some((a) => a.includes('--json-schema'))).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('gemini uses x-goog-api-key header and parses SSE stream', async () => {
    const fetchFn = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      expect(headers['x-goog-api-key']).toBe('gm-key');
      return makeSseResponse([
        `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Chào ' }] } }] })}\n\n`,
        `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'bạn' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2, totalTokenCount: 7 } })}\n\n`,
      ]);
    }) as unknown as typeof fetch;

    const provider = new GeminiProvider({ configId: 'g1', getApiKey: () => 'gm-key', fetchFn });
    const deltas: string[] = [];
    const res = await provider.streamText({ systemPrompt: 's', userPrompt: 'u', model: 'gemini-2.5-flash' }, (d) => deltas.push(d));
    expect(res.text).toBe('Chào bạn');
    expect(res.usage.totalTokens).toBe(7);
  });

  it('openai_compat repairs invalid JSON once via Zod validation retry', async () => {
    let calls = 0;
    const fetchFn = vi.fn(async () => {
      calls++;
      const content = calls === 1 ? '```json\n{"count":"oops"}\n```' : '{"count":3}';
      return new Response(
        JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const provider = new OpenAICompatibleProvider({
      configId: 'o1',
      baseUrl: 'http://127.0.0.1:11434/v1',
      getApiKey: () => null,
      fetchFn,
    });
    const res = await provider.generateStructured(
      { systemPrompt: '', userPrompt: 'count', model: 'local-model', schemaName: 'cnt', jsonSchema: { type: 'object' } },
      z.object({ count: z.number() }),
    );
    expect(calls).toBe(2);
    expect(res.data.count).toBe(3);
  });

  it('anthropic maps 401 to non-retryable PROVIDER_AUTH_FAILED', async () => {
    const fetchFn = vi.fn(async () => new Response('unauthorized', { status: 401 })) as unknown as typeof fetch;
    const provider = new AnthropicProvider({ configId: 'a1', getApiKey: () => 'bad-key', fetchFn });
    await expect(
      provider.generateText({ systemPrompt: '', userPrompt: 'hi', model: 'claude-sonnet-4-20250514' }),
    ).rejects.toMatchObject({
      code: 'PROVIDER_AUTH_FAILED',
      retryable: false,
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(new ProviderError('PROVIDER_AUTH_FAILED').retryable).toBe(false);
  });
});
