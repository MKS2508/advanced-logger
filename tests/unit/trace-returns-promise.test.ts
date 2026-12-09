/**
 * D15 contract test — trace() returns the promise of log(), so callers can
 * await hooks/afterLog. Before, trace() was `void` and dropped the promise.
 *
 * D16 (dead `return this` in setResource) is not observable at runtime and
 * has no test on purpose: a second unreachable return is dead code.
 */
import { describe, it, expect } from 'vitest';
import { Logger } from '../../src/Logger.js';

function makeLogger(): Logger {
    return new Logger({ verbosity: 'trace', outputMode: 'silent', enableStackTrace: false });
}

describe('D15 — trace() returns the dispatch promise', () => {
    it('returns a promise that resolves with the dispatch', async () => {
        const logger = makeLogger();
        const pending = logger.trace('x');

        expect(pending).toBeInstanceOf(Promise);
        await expect(pending).resolves.toBeUndefined();
    });

    it('awaiting it waits for the beforeLog hook', async () => {
        const logger = makeLogger();
        let hookDone = false;
        logger.on('beforeLog', async () => {
            await new Promise(resolve => setTimeout(resolve, 5));
            hookDone = true;
        });

        const pending = logger.trace('x');
        expect(hookDone).toBe(false);
        await pending;
        expect(hookDone).toBe(true);
    });
});
