export interface ParsedSseMessage {
  event?: string;
  data: string;
}

export async function consumeSseStream(
  body: ReadableStream<Uint8Array>,
  onMessage: (msg: ParsedSseMessage) => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let currentEvent: string | undefined;
  let dataLines: string[] = [];

  const flushMessage = () => {
    if (dataLines.length > 0) {
      onMessage({ event: currentEvent, data: dataLines.join('\n') });
    }
    currentEvent = undefined;
    dataLines = [];
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let newlineIdx = buffer.indexOf('\n');
      while (newlineIdx !== -1) {
        const rawLine = buffer.slice(0, newlineIdx);
        buffer = buffer.slice(newlineIdx + 1);
        const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;

        if (line === '') {
          flushMessage();
        } else if (line.startsWith(':')) {
        } else if (line.startsWith('event:')) {
          currentEvent = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart());
        }

        newlineIdx = buffer.indexOf('\n');
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      const line = buffer.trim();
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    flushMessage();
  } finally {
    reader.releaseLock();
  }
}
