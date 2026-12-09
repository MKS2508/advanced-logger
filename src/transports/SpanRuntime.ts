/**
 * @fileoverview SpanRuntime — runtime de spans del trio API
 * `event` / `span` / `startSpan`.
 *
 * Vive en transports/ porque es la extensión del pipeline de dispatch: los
 * {@link SpanRecord} que produce viajan por el {@link TransportManager} junto
 * a los log records, enrutados por kind (`accepts`).
 *
 * Tres responsabilidades:
 *   - **Store único del paquete**: el span activo vive en el mismo
 *     `AsyncLocalStorage` que el MDC y la identidad del run
 *     (`context/RunContext.ts`) — "qué instancia lleva el span" es ambiguo con
 *     MDC por-instancia, el span activo es una propiedad del call stack, no
 *     del logger.
 *   - **Generación de ids** conforme a W3C Trace Context (traceId 16 bytes →
 *     32 hex, spanId 8 bytes → 16 hex) vía `crypto.getRandomValues`.
 *   - **Leak-safety**: registry de spans abiertos; en flush/shutdown se
 *     fuerzan a `end()` con `incomplete: true` y se exportan — nunca se tiran.
 */

import type { Span, SpanAttributes, SpanRecord } from '../types/index.js';
import { getActiveSpanFromContext, getRunContext, runWithSpan } from '../context/RunContext.js';

/**
 * Span activo en el call stack corriente (dentro de `span(fn)`), si lo hay.
 * Lo consumen la correlación log→span (`TransportRecord.traceId/spanId`) y la
 * resolución de `parentSpanId` en spans hijos.
 *
 * El store es el ÚNICO del paquete (`context/RunContext.ts`), compartido con
 * el MDC: un span abierto dentro de un `withContext` conserva los bindings y
 * viceversa.
 */
export function getActiveSpan(): SpanRecord | undefined {
    return getActiveSpanFromContext();
}

/**
 * Ejecuta `fn` con `record` como span activo. Sin ALS disponible (browser),
 * ejecuta `fn` directamente — sin correlación pero funcional.
 */
export function runWithActiveSpan<R>(record: SpanRecord, fn: () => R): R {
    return runWithSpan(record, fn);
}

/** Nanosegundos Unix actuales como string decimal (formato OTLP). */
export function nowUnixNano(): string {
    return String(BigInt(Date.now()) * 1_000_000n);
}

/**
 * Hex aleatorio de `bytes` bytes. Usa `crypto.getRandomValues`; sin
 * `crypto` (runtimes exóticos) degrada a `Math.random` — suficiente para ids
 * de correlación, no para secrets.
 */
function randomHex(bytes: number): string {
    const cryptoObj = (globalThis as { crypto?: { getRandomValues?: (buf: Uint8Array) => Uint8Array } }).crypto;
    if (cryptoObj?.getRandomValues) {
        const buf = new Uint8Array(bytes);
        cryptoObj.getRandomValues(buf);
        let out = '';
        for (const b of buf) {
            out += b.toString(16).padStart(2, '0');
        }
        return out;
    }
    let out = '';
    for (let i = 0; i < bytes * 2; i++) {
        out += Math.floor(Math.random() * 16).toString(16);
    }
    return out;
}

/** Trace id W3C: 16 bytes → 32 chars hex. */
export function generateTraceId(): string {
    return randomHex(16);
}

/** Span id W3C: 8 bytes → 16 chars hex. */
export function generateSpanId(): string {
    return randomHex(8);
}

interface OpenSpanEntry {
    record: SpanRecord;
    /** End normal: cierra el span con su duración real. */
    end: () => void;
    /** End forzado por flush: marca `incomplete: true` antes de cerrar. */
    forceEnd: () => void;
}

/**
 * Registry de spans abiertos (leak-safety). Cubre tanto los de `startSpan()`
 * (externally-ended, el caso del handoff) como los de `span(fn)` en curso:
 * si un flush llega mid-flight, es mejor exportar el span incompleto que
 * tirarlo. El doble-`end()` es no-op, así que el cierre natural posterior no
 * duplica el export.
 */
const openSpans = new Map<SpanRecord, OpenSpanEntry>();

/**
 * Crea el record de span y su {@link Span} handle. El handle registra el
 * span en el registry de abiertos; `onEnd` se invoca una única vez, con el
 * record final (duración real o `incomplete: true`), para su export al
 * pipeline de transports.
 *
 * `end()` solo fija `endTimeUnixNano` si no se fijó antes — así los
 * point-spans (`event()`) pueden fijar `end = start` exacto.
 *
 * @param name - Nombre de la operación.
 * @param attributes - Attributes iniciales (copia propia del record).
 * @param scope - Scope del logger emisor.
 * @param onEnd - Callback de export; recibe el record cerrado.
 * @returns El record (para el ALS store) y el handle del span.
 */
export function createSpan(
    name: string,
    attributes: SpanAttributes | undefined,
    scope: string,
    onEnd: (record: SpanRecord) => void
): { record: SpanRecord; span: Span } {
    const parent = getActiveSpan();
    // Los ids se RECIBEN del run si ya existen (traceparent entrante o span
    // padre): el logger no inventa una traza nueva cuando alguien ya la abrió.
    const run = getRunContext();

    const record: SpanRecord = {
        kind: 'span',
        traceId: parent?.traceId ?? run?.traceId ?? generateTraceId(),
        spanId: generateSpanId(),
        parentSpanId: parent?.spanId ?? run?.parentSpanId,
        name,
        spanKind: 1,
        startTimeUnixNano: nowUnixNano(),
        endTimeUnixNano: '0',
        // El MDC activo viaja también como attributes del span: antes un span
        // abierto dentro de withContext salía sin runId/layer/op.
        attributes: { ...spanAttributesFromMdc(run?.mdc), ...(attributes ?? {}) },
        scope
    };

    let ended = false;

    const finish = (): void => {
        if (ended) return;
        ended = true;
        openSpans.delete(record);
        onEnd(record);
    };

    openSpans.set(record, {
        record,
        end: finish,
        forceEnd: (): void => {
            if (ended) return;
            record.incomplete = true;
            if (record.endTimeUnixNano === '0') {
                record.endTimeUnixNano = nowUnixNano();
            }
            finish();
        }
    });

    const handle: Span = {
        traceId: record.traceId,
        spanId: record.spanId,
        set(key: string, value: string | number | boolean): Span {
            record.attributes[key] = value;
            return handle;
        },
        end(attributes?: SpanAttributes): void {
            if (attributes) {
                Object.assign(record.attributes, attributes);
            }
            if (ended) return;
            if (record.endTimeUnixNano === '0') {
                record.endTimeUnixNano = nowUnixNano();
            }
            finish();
        },
        fail(err: unknown): void {
            if (ended) return;
            const fault = (typeof err === 'object' && err !== null && typeof (err as { code?: unknown }).code === 'string')
                ? err as { code: string; message?: unknown; data?: unknown; cause?: unknown }
                : undefined;
            record.status = {
                code: 2,
                message: fault
                    ? `${fault.code}: ${String(fault.message ?? '')}`
                    : err instanceof Error ? err.message : safeString(err)
            };
            // El código y la causa del fallo viajan como attributes: sin esto
            // un Fault se queda en "[object Object]" dentro del status.
            if (fault) {
                record.attributes['error.code'] = fault.code;
                if (fault.data !== undefined) record.attributes['error.data'] = safeJson(fault.data);
                if (fault.cause !== undefined) record.attributes['error.cause'] = safeJson(fault.cause);
            }
            this.end();
        }
    };

    return { record, span: handle };
}

/**
 * Emite un point-span (`event()`): start = end exactamente, sin registro en
 * abiertos tras el cierre — no hay leak posible. El `parentSpanId` se resuelve
 * contra el span activo si existe, pero NO fija contexto ALS.
 */
export function emitEventSpan(
    name: string,
    attributes: SpanAttributes | undefined,
    scope: string,
    onEnd: (record: SpanRecord) => void
): void {
    const { record, span } = createSpan(name, attributes, scope, onEnd);
    record.endTimeUnixNano = record.startTimeUnixNano;
    span.end();
}

/**
 * Fuerza el cierre de todos los spans abiertos (`incomplete: true`) y los
 * exporta vía el `onEnd` de cada uno. Lo invocan `flushTransports()` /
 * `closeTransports()` / `cleanup()` ANTES del flush real — un span abierto
 * nunca se tira en shutdown.
 *
 * @returns Los records forzados a cerrar (para diagnóstico/tests).
 */
export function forceCloseOpenSpans(): SpanRecord[] {
    // Snapshot: forceEnd muta el Map durante la iteración.
    const snapshot = [...openSpans.values()];
    for (const entry of snapshot) {
        entry.forceEnd();
    }
    return snapshot.map(entry => entry.record);
}

/** Número de spans actualmente abiertos (expuesto para tests/diagnóstico). */
export function openSpanCount(): number {
    return openSpans.size;
}

function safeJson(value: unknown): string {
    try {
        return JSON.stringify(value) ?? String(value);
    } catch {
        return '[unserializable]';
    }
}

function safeString(value: unknown): string {
    try {
        return typeof value === 'object' ? JSON.stringify(value) ?? String(value) : String(value);
    } catch {
        return '[unserializable]';
    }
}

/** MDC → attributes de span: sólo primitivos; el resto se JSON-ea. */
function spanAttributesFromMdc(mdc: Record<string, unknown> | undefined): SpanAttributes {
    const out: SpanAttributes = {};
    for (const [key, value] of Object.entries(mdc ?? {})) {
        if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
            out[key] = value;
        } else if (value !== undefined && value !== null) {
            out[key] = safeJson(value);
        }
    }
    return out;
}
