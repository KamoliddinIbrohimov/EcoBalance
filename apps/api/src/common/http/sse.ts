import type { Request, Response } from 'express';

export interface StreamSink {
  /** Birinchi hodisa: javob qaysi suhbatga yozilayotgani. */
  meta(data: Record<string, unknown>): void;
  delta(text: string): void;
  done(): void;
  error(message: string): void;
}

/**
 * Server-Sent Events javobi. Sarlavhalar birinchi hodisa bilan yuboriladi:
 * shungacha tashlangan xato oddiy HTTP xato bo'lib Nest filtrlariga ketadi
 * (403/429/503 problem+json), keyin esa `{t:'error'}` hodisasi bo'ladi.
 * Mijoz uzilsa `signal` bekor qilinadi (AI so'rovi ham to'xtaydi).
 */
export async function sse(
  req: Request,
  res: Response,
  run: (sink: StreamSink, signal: AbortSignal) => Promise<void>,
  fallbackMessage: string,
): Promise<void> {
  const ctrl = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) ctrl.abort();
  });
  req.on('aborted', () => ctrl.abort());

  let started = false;
  const send = (o: Record<string, unknown>) => {
    if (res.writableEnded || ctrl.signal.aborted) return;
    if (!started) {
      started = true;
      res.status(200).set({
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        // nginx/Caddy buferlamasin — matn bo'lak-bo'lak yetib borsin.
        'X-Accel-Buffering': 'no',
      });
      res.flushHeaders();
    }
    res.write(`data: ${JSON.stringify(o)}\n\n`);
  };
  const sink: StreamSink = {
    meta: (data) => send({ t: 'meta', ...data }),
    delta: (text) => send({ t: 'delta', text }),
    done: () => send({ t: 'done' }),
    error: (message) => send({ t: 'error', message }),
  };

  try {
    await run(sink, ctrl.signal);
  } catch (err) {
    if (!started) throw err;
    sink.error(fallbackMessage);
  }
  if (!res.writableEnded) res.end();
}
