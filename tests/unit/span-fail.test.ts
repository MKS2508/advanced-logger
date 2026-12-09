/**
 * D3 (span half) contract test — Span.fail(fault) keeps code/data/cause.
 *
 * Before: `fail()` did `String(err)`, so a Fault left `status.message` as
 * "[object Object]" and its code/data/cause were lost.
 */
import { describe, it, expect } from 'vitest';
import { Logger } from '../../src/Logger.js';
import type { ITransport, SpanRecord, TransportDispatchRecord } from '../../src/types/index.js';

class CaptureTransport implements ITransport {
    readonly name = 'capture';
    readonly received: TransportDispatchRecord[] = [];
    readonly accepts = ['log', 'span'] as const;

    write(record: TransportDispatchRecord): void {
        this.received.push(record);
    }
}

const tick = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

describe('D3 (span) — Span.fail keeps the fault shape', () => {
    it('a structural fault yields a readable status and error attributes', async () => {
        const capture = new CaptureTransport();
        const logger = new Logger({ verbosity: 'trace', outputMode: 'silent', enableStackTrace: false });
        logger.addTransport({ target: capture });

        const span = logger.startSpan('checkout');
        span.fail({
            code: 'order.missing',
            message: 'no order 7',
            data: { orderId: 7 },
            cause: { code: 'db.timeout', message: 'query timeout' }
        });
        await tick();

        const record = capture.received[0] as SpanRecord;
        expect(record.status).toEqual({ code: 2, message: 'order.missing: no order 7' });
        expect(record.attributes['error.code']).toBe('order.missing');
        expect(record.attributes['error.data']).toBe('{"orderId":7}');
        expect(record.attributes['error.cause']).toBe('{"code":"db.timeout","message":"query timeout"}');
    });

    it('a plain Error keeps its message (control)', async () => {
        const capture = new CaptureTransport();
        const logger = new Logger({ verbosity: 'trace', outputMode: 'silent', enableStackTrace: false });
        logger.addTransport({ target: capture });

        const span = logger.startSpan('plain');
        span.fail(new Error('kaput'));
        await tick();

        const record = capture.received[0] as SpanRecord;
        expect(record.status).toEqual({ code: 2, message: 'kaput' });
        expect(record.attributes['error.code']).toBeUndefined();
    });
});
