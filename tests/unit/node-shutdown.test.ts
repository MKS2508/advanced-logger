/**
 * Shutdown de un CLI — SIGINT/SIGTERM drenan el logger y salen con el
 * código que la shell espera (130 / 143).
 *
 * Sin esto, un Ctrl-C durante una llamada larga mataba el proceso donde
 * estaba y con él las líneas de log ya escritas.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { installShutdownHandlers, signalExitCode } from '../../src/node-module.js';

let dispose: (() => void) | undefined;

afterEach(() => {
    dispose?.();
    dispose = undefined;
});

describe('signalExitCode', () => {
    it('usa 128 + el número de la señal', () => {
        expect(signalExitCode('SIGINT')).toBe(130);
        expect(signalExitCode('SIGTERM')).toBe(143);
    });
});

describe('installShutdownHandlers', () => {
    it('drena el logger y sale con 130 en SIGINT', async () => {
        const drain = vi.fn(async () => {});
        const exit = vi.fn();
        dispose = installShutdownHandlers({ drain, exit });

        process.emit('SIGINT');
        await new Promise((resolve) => setTimeout(resolve, 10));

        expect(drain).toHaveBeenCalledTimes(1);
        expect(exit).toHaveBeenCalledWith(130);
    });

    it('drena el logger y sale con 143 en SIGTERM', async () => {
        const drain = vi.fn(async () => {});
        const exit = vi.fn();
        dispose = installShutdownHandlers({ drain, exit });

        process.emit('SIGTERM');
        await new Promise((resolve) => setTimeout(resolve, 10));

        expect(drain).toHaveBeenCalledTimes(1);
        expect(exit).toHaveBeenCalledWith(143);
    });

    it('sale igualmente si el drenado falla', async () => {
        const drain = vi.fn(async () => {
            throw new Error('broken transport');
        });
        const exit = vi.fn();
        dispose = installShutdownHandlers({ drain, exit });

        process.emit('SIGINT');
        await new Promise((resolve) => setTimeout(resolve, 10));

        expect(exit).toHaveBeenCalledWith(130);
    });

    it('quita los handlers otra vez', async () => {
        const drain = vi.fn(async () => {});
        const exit = vi.fn();
        const remove = installShutdownHandlers({ drain, exit });

        remove();
        process.emit('SIGINT');
        await new Promise((resolve) => setTimeout(resolve, 10));

        expect(drain).not.toHaveBeenCalled();
        expect(exit).not.toHaveBeenCalled();
    });
});
