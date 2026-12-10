/**
 * D3 (logger half) contract tests — logger.fault(f) keeps a fault whole.
 *
 * Before: there was no typed door for a Fault; `error(fault)` flattened it to
 * "[object Object]" and lost code/data/cause. FaultLike is structural, so the
 * no-throw Fault fits without importing no-throw.
 */
import { describe, it, expect } from 'vitest';
import { Logger } from '../../src/Logger.js';
import type { ITransport, TransportDispatchRecord, TransportRecord } from '../../src/types/index.js';

class CaptureTransport implements ITransport {
    readonly name = 'capture';
    readonly received: TransportDispatchRecord[] = [];

    write(record: TransportDispatchRecord): void {
        this.received.push(record);
    }
}

function makeLogger(...transports: ITransport[]): Logger {
    const logger = new Logger({ verbosity: 'trace', outputMode: 'silent', enableStackTrace: false });
    for (const t of transports) {
        logger.addTransport({ target: t });
    }
    return logger;
}

const tick = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

describe('D3 (logger) — fault()', () => {
    it('keeps code, data and the cause chain as attributes', async () => {
        const capture = new CaptureTransport();
        const logger = makeLogger(capture);

        await logger.fault({
            code: 'order.missing',
            message: 'no order 7',
            data: { orderId: 7 },
            cause: {
                code: 'db.timeout',
                message: 'query timeout',
                cause: { code: 'net.down', message: 'connection refused' }
            }
        });
        await tick();

        const record = capture.received[0] as TransportRecord;
        expect(record.msg).toBe('order.missing: no order 7');
        expect(record.attributes).toMatchObject({
            'error.code': 'order.missing',
            'error.message': 'no order 7',
            'error.data': '{"orderId":7}',
            'error.cause.0.code': 'db.timeout',
            'error.cause.0.message': 'query timeout',
            'error.cause.1.code': 'net.down'
        });
    });

    it('follows a cause kept under the no-throw 5 symbol, down to a thrown Error', async () => {
        const capture = new CaptureTransport();
        const logger = makeLogger(capture);
        const CAUSE = Symbol.for('@mks2508/no-throw.cause');
        const inner = { code: 'db.timeout', message: 'query timeout', [CAUSE]: new TypeError('socket hang up') };
        const fault = { code: 'order.missing', message: 'no order 7', [CAUSE]: inner };

        await logger.fault(fault);
        await tick();

        const record = capture.received[0] as TransportRecord;
        expect('cause' in fault).toBe(false);
        expect(record.attributes).toMatchObject({
            'error.cause.0.code': 'db.timeout',
            'error.cause.0.message': 'query timeout',
            'error.cause.1.code': 'TypeError',
            'error.cause.1.message': 'socket hang up'
        });
    });

    it('merges the fault attributes with the active MDC', async () => {
        const capture = new CaptureTransport();
        const logger = makeLogger(capture);

        await logger.withContextAsync({ requestId: 'req-9' }, async () => {
            await logger.fault({ code: 'auth.denied', message: 'nope' });
        });
        await tick();

        const record = capture.received[0] as TransportRecord;
        expect(record.attributes).toMatchObject({ requestId: 'req-9', 'error.code': 'auth.denied' });
    });

    it('caps the cause chain at 5 levels', async () => {
        const capture = new CaptureTransport();
        const logger = makeLogger(capture);

        let cause: Record<string, unknown> | undefined;
        for (let i = 6; i >= 0; i--) {
            cause = { code: `e${i}`, message: `m${i}`, ...(cause ? { cause } : {}) };
        }
        await logger.fault({ code: 'top', message: 'root', cause });
        await tick();

        const attrs = (capture.received[0] as TransportRecord).attributes!;
        expect(attrs['error.cause.0.code']).toBe('e0');
        expect(attrs['error.cause.4.code']).toBe('e4');
        expect(attrs['error.cause.5.code']).toBeUndefined();
    });
});
