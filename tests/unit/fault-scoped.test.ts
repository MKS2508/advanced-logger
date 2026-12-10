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

const CAUSE = Symbol.for('@mks2508/no-throw.cause');
// El logger pinta badges con ANSI según TTY/FORCE_COLOR/NO_COLOR del ambiente y no hay opción de logger que lo fije.
const stripAnsi = (text: string): string => text.replace(/\u001b\[[0-9;]*m/g, '');
const tick = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

function setup(): { logger: Logger; capture: CaptureTransport } {
    const capture = new CaptureTransport();
    const logger = new Logger({ verbosity: 'trace', outputMode: 'silent', enableStackTrace: false });
    logger.addTransport({ target: capture });
    return { logger, capture };
}

const makeFault = () => ({
    code: 'order.missing',
    message: 'no order 7',
    data: { orderId: 7 },
    [CAUSE]: { code: 'db.timeout', message: 'query timeout', [CAUSE]: new TypeError('socket hang up') }
});

const scopes = {
    scope: (l: Logger) => l.scope('S'),
    component: (l: Logger) => l.component('C'),
    api: (l: Logger) => l.api('A'),
    context: (l: Logger) => l.scope('S').context('ctx')
} as const;

describe('fault() on scoped loggers', () => {
    for (const [kind, make] of Object.entries(scopes)) {
        it(`${kind}: keeps code, symbol-kept cause chain, scope prefix and level`, async () => {
            const { logger, capture } = setup();
            await make(logger).fault(makeFault());
            await tick();

            const record = capture.received[0] as TransportRecord;
            expect(record.level).toBe('error');
            expect(stripAnsi(record.msg)).toContain('order.missing: no order 7');
            expect(record.attributes).toMatchObject({
                'error.code': 'order.missing',
                'error.data': '{"orderId":7}',
                'error.cause.0.code': 'db.timeout',
                'error.cause.1.code': 'TypeError',
                'error.cause.1.message': 'socket hang up'
            });
        });
    }

    it('component: keeps the scope prefix in the message and the active MDC', async () => {
        const { logger, capture } = setup();
        const log = logger.component('Orders');
        await logger.withContextAsync({ requestId: 'req-1' }, async () => {
            await log.fault({ code: 'x.y', message: 'boom' });
        });
        await tick();

        const record = capture.received[0] as TransportRecord;
        expect(stripAnsi(record.msg)).toBe('[COMPONENT] [ORDERS] x.y: boom');
        expect(record.attributes).toMatchObject({ requestId: 'req-1', 'error.code': 'x.y' });
    });

    it('formats msg exactly like error() on the same scope, whatever the color mode', async () => {
        const { logger, capture } = setup();
        const log = logger.component('Orders');
        await log.error('x.y: boom');
        await log.fault({ code: 'x.y', message: 'boom' });
        await tick();

        const [viaError, viaFault] = capture.received as TransportRecord[];
        expect(viaFault!.msg).toBe(viaError!.msg);
        expect(viaFault!.level).toBe(viaError!.level);
    });

    it('does not leak attributes into the next record when the level is filtered', async () => {
        const { logger, capture } = setup();
        logger.setVerbosity('critical');
        await logger.component('C').fault({ code: 'a.b', message: 'm' });
        logger.setVerbosity('trace');
        await logger.component('C').info('plain');
        await tick();

        const record = capture.received[0] as TransportRecord;
        expect(record.attributes?.['error.code']).toBeUndefined();
    });
});
