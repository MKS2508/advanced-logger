/**
 * D1 + D14 contract tests.
 *
 * D1: success() rendered and called handlers itself AND re-logged through
 * log() → two console lines and two handler calls per call.
 * D14: _dispatchTag set before a filtered log survived the early return and
 * tagged the NEXT record.
 */
import { describe, it, expect, vi } from 'vitest';
import { Logger } from '../../src/Logger.js';
import type {
    ILogHandler,
    ITransport,
    TransportDispatchRecord,
    TransportRecord
} from '../../src/types/index.js';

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

describe('D1 — success() is a single path', () => {
    it('writes exactly one console line', async () => {
        const logger = new Logger({ verbosity: 'trace', enableStackTrace: false });
        const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
        try {
            await logger.success('done');
            expect(spy).toHaveBeenCalledTimes(1);
        } finally {
            spy.mockRestore();
        }
    });

    it('calls legacy handlers exactly once', async () => {
        const logger = makeLogger();
        let calls = 0;
        logger.addHandler({
            handle: () => {
                calls++;
            }
        } as unknown as ILogHandler);
        await logger.success('done');
        expect(calls).toBe(1);
    });

    it('dispatches exactly one record, tagged success', async () => {
        const capture = new CaptureTransport();
        const logger = makeLogger(capture);

        await logger.success('done');
        await tick();

        expect(capture.received).toHaveLength(1);
        expect((capture.received[0] as TransportRecord).tag).toBe('success');
    });
});

describe('D14 — dispatch state does not leak past an early return', () => {
    it('a filtered logWithBindingsAndTag does not tag the next log', async () => {
        const capture = new CaptureTransport();
        const logger = makeLogger(capture);

        logger.setVerbosity('warn'); // info filtered
        await logger.logWithBindingsAndTag({}, 'info', 'success', 'filtered');
        logger.setVerbosity('trace');
        await logger.info('next');
        await tick();

        expect(capture.received).toHaveLength(1);
        expect((capture.received[0] as TransportRecord).tag).toBeUndefined();
    });
});
