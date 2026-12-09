/**
 * D4 contract tests — the hook entry carries the same identity as the record:
 * MDC context, correlationId, traceId, spanId and traceparent.
 *
 * Before: HookLogEntry declared `context?` and docs/hooks.md documented
 * `entry.context?.token`, but log() built the entry without any of it, so a
 * hook could neither redact by context nor read the trace id.
 */
import { describe, it, expect } from 'vitest';
import { Logger } from '../../src/Logger.js';
import type { HookLogEntry } from '../../src/types/index.js';

function makeLogger(): Logger {
    return new Logger({ verbosity: 'trace', outputMode: 'silent', enableStackTrace: false });
}

describe('D4 — hook entry identity', () => {
    it('beforeLog sees the MDC context and the run identity', async () => {
        const logger = makeLogger();
        const seen: HookLogEntry[] = [];
        logger.on('beforeLog', entry => {
            seen.push({ ...entry });
        });

        await logger.withContextAsync({ requestId: 'req-1' }, async () => {
            await logger.span('op', async () => {
                await logger.info('inside');
            });
        });

        expect(seen).toHaveLength(1);
        const entry = seen[0]!;
        expect(entry.context).toMatchObject({ requestId: 'req-1' });
        expect(entry.traceId).toMatch(/^[0-9a-f]{32}$/);
        expect(entry.spanId).toMatch(/^[0-9a-f]{16}$/);
        expect(entry.correlationId).toBe(entry.traceId);
        expect(entry.traceparent).toBe(`00-${entry.traceId}-${entry.spanId}-01`);
    });

    it('afterLog sees the same identity fields', async () => {
        const logger = makeLogger();
        const seen: HookLogEntry[] = [];
        logger.on('afterLog', entry => {
            seen.push({ ...entry });
        });

        await logger.withContextAsync({ tenant: 'acme' }, async () => {
            await logger.info('done');
        });
        // afterLog is fire-and-forget: give it a tick.
        await new Promise(resolve => setImmediate(resolve));

        expect(seen).toHaveLength(1);
        expect(seen[0]!.context).toMatchObject({ tenant: 'acme' });
        expect(seen[0]!.traceId).toBeUndefined(); // no span/traceparent adopted
        expect(seen[0]!.traceparent).toBeUndefined();
    });

    it('withTraceparent: hook entry adopts the incoming trace identity', async () => {
        const logger = makeLogger();
        const seen: HookLogEntry[] = [];
        logger.on('beforeLog', entry => {
            seen.push({ ...entry });
        });
        const tp = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';

        logger.withTraceparent(tp, () => {
            void logger.info('remote');
        });
        await new Promise(resolve => setImmediate(resolve));

        expect(seen).toHaveLength(1);
        expect(seen[0]!.traceId).toBe('4bf92f3577b34da6a3ce929d0e0e4736');
    });
});
