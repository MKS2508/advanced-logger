/**
 * D10 + D11 contract tests.
 *
 * D10: the visual methods (table/group/groupEnd/timeEnd/logWithSVG/
 * logAnimated) put the raw context record into attributes, bypassing
 * toLogAttributes → non-OTLP-safe objects in the record.
 * D11: OtlpTransport announced scope.version '5.1.0' (pre-reset line) and
 * forwarded invalid trace/span ids as-is.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Logger } from '../../src/Logger.js';
import { OtlpTransport } from '../../src/transports/OtlpTransport.js';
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

const pkg = JSON.parse(
    readFileSync(new URL('../../package.json', import.meta.url), 'utf8')
) as { version: string };

const sampleRecord: TransportRecord = {
    level: 'info',
    levelValue: 1,
    severityNumber: 9,
    severityText: 'INFO',
    time: Date.now(),
    msg: 'sample'
};

describe('D10 — visual methods emit OTLP-safe attributes', () => {
    const emitters: Array<[string, (logger: Logger) => void]> = [
        ['table', logger => logger.table([{ a: 1 }])],
        ['group', logger => logger.group('g')],
        ['groupEnd', logger => {
            logger.group('g');
            logger.groupEnd();
        }],
        ['timeEnd', logger => {
            logger.time('t');
            logger.timeEnd('t');
        }],
        ['logWithSVG', logger => logger.logWithSVG('svg', '<svg></svg>')],
        ['logAnimated', logger => logger.logAnimated('anim', 1)]
    ];

    for (const [name, emit] of emitters) {
        it(`${name}() maps the context through toLogAttributes`, async () => {
            const capture = new CaptureTransport();
            const logger = makeLogger(capture);

            await logger.withContextAsync({ nested: { a: 1 }, plain: 'x' }, async () => {
                emit(logger);
            });
            await tick();

            const record = capture.received[capture.received.length - 1] as TransportRecord;
            expect(record.attributes).toMatchObject({ plain: 'x', nested: '{"a":1}' });
            expect(typeof record.attributes!['nested']).toBe('string');
        });
    }
});

describe('D11 — OTLP scope identity and id validation', () => {
    it('announces the real package version, not the pre-reset 5.1.0', () => {
        const transport = new OtlpTransport({
            endpoint: 'https://collector.example.com:4318',
            serviceName: 'scope-test'
        });
        const payload = transport.buildPayload([sampleRecord]);

        expect(payload.resourceLogs[0]!.scopeLogs[0]!.scope.version).toBe(pkg.version);
    });

    it('drops invalid trace/span ids before sending them', () => {
        const transport = new OtlpTransport({
            endpoint: 'https://collector.example.com:4318',
            serviceName: 'scope-test'
        });
        const payload = transport.buildPayload([{ ...sampleRecord, traceId: 'not-hex', spanId: '123' }]);

        const record = payload.resourceLogs[0]!.scopeLogs[0]!.logRecords[0]!;
        expect(record.traceId).toBeUndefined();
        expect(record.spanId).toBeUndefined();
    });

    it('keeps well-formed ids (control)', () => {
        const transport = new OtlpTransport({
            endpoint: 'https://collector.example.com:4318',
            serviceName: 'scope-test'
        });
        const traceId = 'a'.repeat(32);
        const spanId = 'b'.repeat(16);
        const payload = transport.buildPayload([{ ...sampleRecord, traceId, spanId }]);

        const record = payload.resourceLogs[0]!.scopeLogs[0]!.logRecords[0]!;
        expect(record.traceId).toBe(traceId);
        expect(record.spanId).toBe(spanId);
    });
});
