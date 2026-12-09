/**
 * D8 + D9 contract tests — one RunContext for MDC + span + run identity,
 * W3C traceparent in/out, ids adopted from the run, operationId propagation.
 *
 * D8: the span used to live in its own ALS, blind to the MDC. A span opened
 * inside `withContext` came out without the bindings as attributes.
 * D9: there was no way in/out for a remote traceparent, `event()` opened a
 * fresh trace per event, and the operation id never reached the record.
 */
import { describe, it, expect } from 'vitest';
import { Logger } from '../../src/Logger.js';
import { OtlpTransport } from '../../src/transports/OtlpTransport.js';
import type {
    ITransport,
    SpanRecord,
    TransportDispatchRecord,
    TransportRecord
} from '../../src/types/index.js';

class CaptureTransport implements ITransport {
    readonly name = 'capture';
    readonly received: TransportDispatchRecord[] = [];

    constructor(readonly accepts?: readonly ('log' | 'span')[]) {}

    write(record: TransportDispatchRecord): void {
        this.received.push(record);
    }
}

function makeLogger(...transports: ITransport[]): Logger {
    const logger = new Logger({
        verbosity: 'trace',
        outputMode: 'silent',
        enableStackTrace: false
    });
    for (const t of transports) {
        logger.addTransport({ target: t });
    }
    return logger;
}

const tick = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

function isSpanRecord(r: TransportDispatchRecord): r is SpanRecord {
    return (r as SpanRecord).kind === 'span';
}

function spansOf(capture: CaptureTransport): SpanRecord[] {
    return capture.received.filter(isSpanRecord);
}

function logsOf(capture: CaptureTransport): TransportRecord[] {
    return capture.received.filter((r): r is TransportRecord => !isSpanRecord(r));
}

const REMOTE_TRACE_ID = '4bf92f3577b34da6a3ce929d0e0e4736';
const REMOTE_PARENT_ID = '00f067aa0ba902b7';
const REMOTE_TRACEPARENT = `00-${REMOTE_TRACE_ID}-${REMOTE_PARENT_ID}-01`;

describe('D8 — one RunContext: span sees the MDC', () => {
    it('span opened inside withContext carries the MDC bindings as attributes', async () => {
        const capture = new CaptureTransport(['log', 'span']);
        const logger = makeLogger(capture);

        await logger.withContextAsync({ runId: 'run-1', layer: 'api' }, async () => {
            await logger.span('op', async () => {
                // inside the span, inside the MDC scope
            });
        });

        const spans = spansOf(capture);
        expect(spans).toHaveLength(1);
        expect(spans[0]!.attributes).toMatchObject({ runId: 'run-1', layer: 'api' });
    });

    it('explicit span attributes win over the MDC overlay', async () => {
        const capture = new CaptureTransport(['log', 'span']);
        const logger = makeLogger(capture);

        await logger.withContextAsync({ target: 'from-mdc' }, async () => {
            await logger.span('op', { target: 'explicit' }, async () => {});
        });

        expect(spansOf(capture)[0]!.attributes).toMatchObject({ target: 'explicit' });
    });
});

describe('D9 — W3C traceparent in/out and run identity', () => {
    it('withTraceparent adopts the incoming trace id and parent span id', async () => {
        const capture = new CaptureTransport(['log', 'span']);
        const logger = makeLogger(capture);

        logger.withTraceparent(REMOTE_TRACEPARENT, () => {
            logger.event('evt');
        });
        await tick();

        const span = spansOf(capture)[0]!;
        expect(span.traceId).toBe(REMOTE_TRACE_ID);
        expect(span.parentSpanId).toBe(REMOTE_PARENT_ID);
    });

    it('two events under one withTraceparent share the trace id', async () => {
        const capture = new CaptureTransport(['log', 'span']);
        const logger = makeLogger(capture);

        logger.withTraceparent(REMOTE_TRACEPARENT, () => {
            logger.event('a');
            logger.event('b');
        });
        await tick();

        const spans = spansOf(capture);
        expect(spans).toHaveLength(2);
        expect(new Set(spans.map(s => s.traceId))).toEqual(new Set([REMOTE_TRACE_ID]));
    });

    it('logs inside the run carry the adopted trace id', async () => {
        const capture = new CaptureTransport(['log']);
        const logger = makeLogger(capture);

        logger.withTraceparent(REMOTE_TRACEPARENT, () => {
            void logger.info('inside');
        });
        await tick();

        const logs = logsOf(capture);
        expect(logs).toHaveLength(1);
        expect(logs[0]!.traceId).toBe(REMOTE_TRACE_ID);
    });

    it('traceparent() exposes the outgoing header and is undefined outside a run', async () => {
        const logger = makeLogger();

        let inside: string | undefined;
        await logger.withTraceparent(REMOTE_TRACEPARENT, async () => {
            await logger.span('op', async () => {
                inside = logger.traceparent();
            });
        });

        expect(inside).toMatch(new RegExp(`^00-${REMOTE_TRACE_ID}-[0-9a-f]{16}-01$`));
        expect(logger.traceparent()).toBeUndefined();
    });

    it('traceparent() forwards the received parent when no span is open', () => {
        const logger = makeLogger();

        const inside = logger.withTraceparent(REMOTE_TRACEPARENT, () => logger.traceparent());

        expect(inside).toBe(REMOTE_TRACEPARENT);
    });

    it('ignores an invalid traceparent and still runs fn', () => {
        const logger = makeLogger();
        const allZero = `00-${'0'.repeat(32)}-${'0'.repeat(16)}-01`;
        let ran = false;

        logger.withTraceparent(allZero, () => {
            ran = true;
        });
        logger.withTraceparent('not-a-traceparent', () => {
            ran = true;
        });

        expect(ran).toBe(true);
        expect(logger.traceparent()).toBeUndefined();
    });

    it('operationId from the MDC is copied to the record (operationId wins over runId)', async () => {
        const capture = new CaptureTransport(['log']);
        const logger = makeLogger(capture);

        await logger.withContextAsync({ operationId: 'op-42', runId: 'run-7' }, async () => {
            await logger.info('with operationId');
        });
        await logger.withContextAsync({ runId: 'run-7' }, async () => {
            await logger.info('with runId only');
        });
        await tick();

        const logs = logsOf(capture);
        expect(logs[0]!.operationId).toBe('op-42');
        expect(logs[1]!.operationId).toBe('run-7');
    });

    it('OtlpTransport maps operationId to the operation.id attribute', () => {
        const transport = new OtlpTransport({
            endpoint: 'https://collector.example.com:4318',
            serviceName: 'run-context-test',
            batchSize: 1000,
            maxRetries: 0
        });
        const record = {
            level: 'info',
            levelValue: 1,
            severityNumber: 9,
            severityText: 'INFO',
            time: Date.now(),
            msg: 'op',
            operationId: 'op-42'
        } as TransportRecord;

        const payload = transport.buildPayload([record]);
        const attrs = payload.resourceLogs[0]!.scopeLogs[0]!.logRecords[0]!.attributes ?? [];
        const operation = attrs.find(a => a.key === 'operation.id');
        expect(operation).toBeDefined();
        expect(operation!.value).toEqual({ stringValue: 'op-42' });
    });
});
