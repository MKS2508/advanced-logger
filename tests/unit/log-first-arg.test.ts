/**
 * D2 contract tests — a non-string first argument is described readably and
 * kept as an extra argument.
 *
 * Before: `logger.error(err)` printed `[object Object]` and dropped the object
 * (message was `String(args[0])`, extra args were `args.slice(1)`).
 */
import { describe, it, expect, vi } from 'vitest';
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

function logsOf(capture: CaptureTransport): TransportRecord[] {
    return capture.received as TransportRecord[];
}

describe('D2 — non-string first argument', () => {
    it('describes an Error as `name: message` instead of [object Object]', async () => {
        const capture = new CaptureTransport();
        const logger = makeLogger(capture);

        await logger.error(new Error('boom'));
        await tick();

        expect(logsOf(capture)[0]!.msg).toBe('Error: boom');
    });

    it('describes a fault-like object as `code: message`', async () => {
        const capture = new CaptureTransport();
        const logger = makeLogger(capture);

        await logger.info({ code: 'order.missing', message: 'no order 7' });
        await tick();

        expect(logsOf(capture)[0]!.msg).toBe('order.missing: no order 7');
    });

    it('falls back to bounded JSON for a plain object', async () => {
        const capture = new CaptureTransport();
        const logger = makeLogger(capture);

        await logger.info({ a: 1 });
        await tick();

        expect(logsOf(capture)[0]!.msg).toBe('{"a":1}');
    });

    it('keeps a string first argument as the message (control)', async () => {
        const capture = new CaptureTransport();
        const logger = makeLogger(capture);

        await logger.info('plain');
        await tick();

        expect(logsOf(capture)[0]!.msg).toBe('plain');
    });

    it('keeps the non-string value as an extra console argument', () => {
        const logger = new Logger({ verbosity: 'trace', enableStackTrace: false });
        const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
        try {
            logger.info({ a: 1 });
            expect(spy).toHaveBeenCalledTimes(1);
            const call = spy.mock.calls[0]!;
            // [format, ...styles, ...additionalArgs]
            expect(call.slice(1)).toContainEqual({ a: 1 });

            spy.mockClear();
            logger.info(new Error('boom'));
            const errCall = spy.mock.calls[0]!;
            expect(errCall.some(arg => (arg as { message?: unknown })?.message === 'boom')).toBe(true);
        } finally {
            spy.mockRestore();
        }
    });
});
