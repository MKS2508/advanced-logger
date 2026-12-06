/**
 * @fileoverview Entry point for ./node subpath.
 *
 * Node-only utilities for CLIs. Use the main entry (`@mks2508/better-logger`)
 * for cross-runtime APIs. This subpath exists so future Node-only features
 * (file-based log capture, fs-backed rotation, etc.) can land here without
 * polluting the default bundle.
 *
 * ## Shutdown de un CLI
 *
 * El logger escribe por un pipeline asíncrono: los bytes salen del proceso
 * un tick después de la llamada que los produjo. Sin nada que hacer, un
 * `process.exit()` justo después de un `logger.info(...)` se lleva la línea
 * por delante (medido: por un pipe, la salida no llegaba — el `await` del
 * pipeline de hooks `beforeLog` la retrasaba un microtask).
 *
 * Desde 0.19.0 el camino de emisión **no difiere** cuando no hay hooks
 * `beforeLog` registrados: la escritura ocurre en el tick del caller, así
 * que un `process.exit()` ya no se lleva nada. Este módulo cubre el otro
 * lado — la salida **por señal** (Ctrl-C, `kill`), donde el proceso muere
 * por el signal y hay que drenar antes:
 *
 * ```typescript
 * import { installShutdownHandlers } from '@mks2508/better-logger/node';
 *
 * installShutdownHandlers();   // SIGINT/SIGTERM → drenar y salir con 130/143
 * ```
 */
import logger from './index.js';

/**
 * Opciones del helper de shutdown. Inyectables para poder probarlo sin
 * tocar el proceso.
 */
export interface IShutdownOptions {
    /**
     * Drena los transports. Por defecto, `logger.cleanup()` — el drain +
     * reset que recomienda la doc para un shutdown de proceso.
     */
    drain?: () => Promise<void>;
    /**
     * Sale del proceso. Por defecto, `process.exit(code)`.
     */
    exit?: (code: number) => void;
}

/**
 * El código de salida que espera una shell para una señal: 128 + el número
 * de la señal.
 *
 * @param signal - La señal recibida.
 * @returns El código de salida (130 para SIGINT, 143 para SIGTERM).
 */
export function signalExitCode(signal: NodeJS.Signals): number {
    return 128 + (signal === 'SIGINT' ? 2 : 15);
}

/**
 * Conecta SIGINT/SIGTERM a un shutdown limpio: drena el logger y sale con
 * el código que la shell espera para esa señal.
 *
 * Sin esto, un Ctrl-C durante una llamada larga mataba el proceso donde
 * estaba y con él las líneas de log ya escritas.
 *
 * @param options - Drenado y salida inyectables (el seam de test).
 * @returns Una función que quita los handlers de nuevo.
 *
 * @example
 * ```typescript
 * import { installShutdownHandlers } from '@mks2508/better-logger/node';
 *
 * const remove = installShutdownHandlers();
 * // ... remove() para dejar el proceso como estaba
 * ```
 */
export function installShutdownHandlers(options: IShutdownOptions = {}): () => void {
    const drain = options.drain ?? (() => logger.cleanup());
    const exit = options.exit ?? ((code: number) => process.exit(code));

    // Una closure por señal: el nombre de la señal no se lee del
    // argumento del listener (un `process.emit` programático no lleva
    // ninguno).
    const shutdown = (signal: NodeJS.Signals): void => {
        void drain()
            // Un transport roto no puede dejar el proceso vivo.
            .catch(() => {})
            .finally(() => exit(signalExitCode(signal)));
    };

    const onInterrupt = (): void => shutdown('SIGINT');
    const onTerminate = (): void => shutdown('SIGTERM');

    process.on('SIGINT', onInterrupt);
    process.on('SIGTERM', onTerminate);

    return () => {
        process.off('SIGINT', onInterrupt);
        process.off('SIGTERM', onTerminate);
    };
}
