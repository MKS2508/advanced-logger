/**
 * D12 contract test — stack capture is off the default hot path.
 *
 * Before: `enableStackTrace: true` (the default) captured and parsed a stack
 * on EVERY line, measured at 2.24× the cost of a bare log. Now the default
 * only captures on error/critical, where the location actually pays.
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

function makeLogger(): { logger: Logger; capture: CaptureTransport } {
    const capture = new CaptureTransport();
    const logger = new Logger({ verbosity: 'trace', outputMode: 'silent' });
    logger.addTransport({ target: capture });
    return { logger, capture };
}

const tick = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

describe('D12 — stack capture only on error/critical by default', () => {
    it('info does not carry a caller location', async () => {
        const { logger, capture } = makeLogger();
        await logger.info('fast path');
        await tick();

        expect((capture.received[0] as TransportRecord).location).toBeUndefined();
    });

    it('error still carries the caller location (control)', async () => {
        const { logger, capture } = makeLogger();
        await logger.error('needs a location');
        await tick();

        expect((capture.received[0] as TransportRecord).location).toBeDefined();
        expect((capture.received[0] as TransportRecord).location!.file).toContain('stack-capture-default.test');
    });

    it('enableStackTrace: false disables error capture too', async () => {
        const capture = new CaptureTransport();
        const logger = new Logger({ verbosity: 'trace', outputMode: 'silent', enableStackTrace: false });
        logger.addTransport({ target: capture });

        await logger.error('no stack');
        await tick();

        expect((capture.received[0] as TransportRecord).location).toBeUndefined();
    });
});
