/**
 * D6 + D7 contract tests.
 *
 * D6: child() built a brand-new Logger that lost the parent's transports,
 * hooks and serializers — the request-scoped logger emitted nowhere.
 * D7: clearContext() dropped the LogContext keys but kept child bindings, so
 * `child({r}).clearContext().info()` still carried `r`.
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

class Widget {
    constructor(readonly id: number) {}
}

function makeLogger(...transports: ITransport[]): Logger {
    const logger = new Logger({ verbosity: 'trace', outputMode: 'silent', enableStackTrace: false });
    for (const t of transports) {
        logger.addTransport({ target: t });
    }
    return logger;
}

const tick = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

describe('D6 — child() shares the parent bridges', () => {
    it('child logs reach the parent transports', async () => {
        const capture = new CaptureTransport();
        const parent = makeLogger(capture);

        const child = parent.child({ requestId: 'req-1' });
        await child.info('from child');
        await tick();

        const record = capture.received[0] as TransportRecord;
        expect(record.msg).toBe('from child');
        expect(record.attributes).toMatchObject({ requestId: 'req-1' });
    });

    it('child logs run the parent beforeLog hooks', async () => {
        const capture = new CaptureTransport();
        const parent = makeLogger(capture);
        parent.on('beforeLog', entry => ({ message: `hooked:${entry.message}` }));

        const child = parent.child({});
        await child.info('x');
        await tick();

        expect((capture.received[0] as TransportRecord).msg).toBe('hooked:x');
    });

    it('child logs use the parent serializers', async () => {
        const capture = new CaptureTransport();
        const parent = makeLogger(capture);
        parent.addSerializer(Widget as new (...args: unknown[]) => Widget, (w: Widget) => `widget:${w.id}`);

        const child = parent.child({});
        await child.info(new Widget(3));
        await tick();

        expect((capture.received[0] as TransportRecord).msg).toBe('widget:3');
    });
});

describe('D7 — clearContext() drops child bindings', () => {
    it('bindings from child() do not survive clearContext()', async () => {
        const capture = new CaptureTransport();
        const parent = makeLogger(capture);

        const child = parent.child({ leaked: 'yes' });
        child.clearContext();
        await child.info('after clear');
        await tick();

        const record = capture.received[0] as TransportRecord;
        expect(record.attributes ?? {}).not.toHaveProperty('leaked');
    });

    it('clearContext() keeps the logger usable (control)', async () => {
        const capture = new CaptureTransport();
        const parent = makeLogger(capture);

        const child = parent.child({ k: 1 });
        child.clearContext();
        child.withContext({ fresh: 2 }, () => {
            void child.info('scoped');
        });
        await tick();

        expect((capture.received[0] as TransportRecord).attributes).toMatchObject({ fresh: 2 });
    });
});
