/**
 * @fileoverview RunContext — el ÚNICO AsyncLocalStorage del paquete.
 *
 * Antes había dos stores independientes: uno para el MDC de logs
 * (`context/LogContext.ts`) y otro para el span activo
 * (`transports/SpanRuntime.ts`). Eran dos `run()` por petición y ninguna
 * identidad compartida: el span no veía el MDC, el MDC no veía el span, y
 * los hooks no veían ninguno de los dos.
 *
 * Este store lleva las tres cosas juntas:
 *   - `mdc`: los bindings estructurados del logger,
 *   - `span`: el span activo (si lo hay),
 *   - `traceId` / `spanId` / `parentSpanId`: la identidad del run, que puede
 *     venir de fuera (`withTraceparent`) y que el logger NO regenera.
 */
import { resolveAsyncLocalStorage, type AsyncLocalStorageLike } from '../utils/asyncLocalStorage.js';
import type { SpanRecord } from '../types/index.js';

/** Contenido del store único del run. */
export interface RunContextStore {
    /** Bindings de MDC visibles a logs y hooks. */
    mdc: Record<string, unknown>;
    /** Span activo en este call stack. */
    span?: SpanRecord;
    /** Identidad del run, recibida de fuera o heredada del span raíz. */
    traceId?: string;
    /** Span actual del run (el del span activo o el que llegó en el sobre). */
    spanId?: string;
    /** Span remoto del que cuelga este run (el `parent-id` del traceparent entrante). */
    parentSpanId?: string;
    /** Flags W3C del traceparent entrante (default 01). */
    traceFlags?: string;
}

type RunALS = AsyncLocalStorageLike<RunContextStore>;

let runStore: RunALS | undefined;
let activated = false;

/**
 * Resuelve el ALS del run una sola vez. Mismo helper de capas que usaba cada
 * store por separado; ahora lo resuelve uno solo.
 */
export function activateRunContext(): RunALS | undefined {
    if (!activated) {
        activated = true;
        runStore = resolveAsyncLocalStorage<RunContextStore>();
    }
    return runStore;
}

/** Store del run actual, si hay un scope activo. */
export function getRunContext(): RunContextStore | undefined {
    return (activated ? runStore : undefined)?.getStore();
}

/** Ejecuta `fn` con `next` como store del run. Sin ALS, ejecuta `fn` directo. */
export function runInContext<R>(next: RunContextStore, fn: () => R): R {
    const als = activateRunContext();
    return als ? als.run(next, fn) : fn();
}

/** MDC visible ahora mismo (vacío fuera de un scope). */
export function getMdc(): Record<string, unknown> {
    return getRunContext()?.mdc ?? {};
}

/** Span activo ahora mismo, si lo hay. */
export function getActiveSpanFromContext(): SpanRecord | undefined {
    return getRunContext()?.span;
}

/** Identidad del run visible ahora mismo. */
export function getTraceIdentity(): Pick<RunContextStore, 'traceId' | 'spanId' | 'parentSpanId' | 'traceFlags'> {
    const store = getRunContext();
    return {
        traceId: store?.traceId,
        spanId: store?.spanId,
        parentSpanId: store?.parentSpanId,
        traceFlags: store?.traceFlags
    };
}

/**
 * Entra en un scope de MDC mergeando `bindings` sobre `base` y sobre lo que ya
 * haya activo. Un solo `run()`; el span activo (si lo hay) se conserva.
 */
export function enterMdc<R>(
    bindings: Record<string, unknown>,
    base: Record<string, unknown>,
    fn?: () => R
): R | undefined {
    if (!fn) return undefined;
    const current = getRunContext();
    const next: RunContextStore = {
        ...current,
        mdc: { ...base, ...(current?.mdc ?? {}), ...bindings }
    };
    return runInContext(next, fn);
}

/** Entra en un scope con `record` como span activo, conservando el MDC y la identidad. */
export function runWithSpan<R>(record: SpanRecord, fn: () => R): R {
    const current = getRunContext();
    const next: RunContextStore = {
        ...current,
        mdc: current?.mdc ?? {},
        span: record,
        traceId: record.traceId,
        spanId: record.spanId,
        parentSpanId: record.parentSpanId
    };
    return runInContext(next, fn);
}
