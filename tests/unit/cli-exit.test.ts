/**
 * CLI exit behaviour — la línea de log tiene que llegar antes de que el
 * proceso se vaya.
 *
 * El logger escribe por un pipeline asíncrono: los bytes salen del proceso
 * un tick después de la llamada que los produjo. Un `logger.info(...)`
 * seguido de `process.exit()` se llevaba la línea por delante (medido: por
 * un pipe, la salida no llegaba).
 *
 * Estos tests fijan el comportamiento:
 * - sin hooks `beforeLog` registrados, la escritura ocurre en el tick del
 *   caller (y por tanto un `process.exit()` justo después ya no la pierde);
 * - con hooks `beforeLog` registrados, el camino async documentado se
 *   mantiene (el hook muta el mensaje).
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Logger } from '../../src/Logger.js';
import type { TransportRecord } from '../../src/types/index.js';
import { cleanup } from '../setup.js';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));

/**
 * El binario de bun, resuelto AL CARGAR el módulo.
 *
 * El `cleanup()` compartido borra todas las vars de entorno que no están
 * en su lista segura — PATH incluida — así que desde el segundo test
 * `spawn('bun')` ya no lo encuentra (medido: `spawn bun ENOENT`).
 */
const BUN_BINARY = resolveBun();

function resolveBun(): string {
    const fromExecPath = process.env.npm_execpath;
    if (fromExecPath && /(?:^|\/)bun(?:\.exe)?$/.test(fromExecPath)) {
        return fromExecPath;
    }
    for (const dir of (process.env.PATH ?? '').split(':')) {
        if (!dir) continue;
        const candidate = join(dir, 'bun');
        if (existsSync(candidate)) return candidate;
    }
    return 'bun';
}

interface ISpawnResult {
    stdout: string;
    stderr: string;
    code: number | null;
}

/**
 * Lanza un hijo que loguea y se va, con la salida en pipe.
 * @param script - El código del hijo.
 * @returns Lo que salió por los pipes y el código de salida.
 */
function runChild(script: string): Promise<ISpawnResult> {
    return new Promise((resolveRun, rejectRun) => {
        const child = spawn(BUN_BINARY, ['-e', script], {
            cwd: REPO_ROOT,
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
        child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
        child.on('error', (error) => rejectRun(error));
        child.on('close', (code) => resolveRun({ stdout, stderr, code }));
    });
}

afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
});

describe('CLI exit — la salida no se pierde', () => {
    it('escribe la línea en el tick del caller si no hay hooks beforeLog', () => {
        const logger = new Logger({ verbosity: 'debug' });
        const spy = vi.spyOn(console, 'log').mockImplementation(() => {});

        logger.info('sync-marker');

        // Sin await: la escritura tiene que haber ocurrido YA.
        expect(spy).toHaveBeenCalled();
        expect(String(spy.mock.calls[0][0])).toContain('sync-marker');
    });

    it('despacha al transport en el tick del caller si no hay hooks beforeLog', () => {
        const records: TransportRecord[] = [];
        const logger = new Logger({ verbosity: 'debug' });
        logger.addTransport({
            target: {
                name: 'capture',
                write(record: TransportRecord) { records.push(record); },
                flush: async () => {},
                close: async () => {},
            },
            level: 'trace',
        });

        logger.info('transport-marker');

        expect(records).toHaveLength(1);
        expect(records[0].msg).toBe('transport-marker');
    });

    it('mantiene el camino async documentado cuando hay un hook beforeLog', async () => {
        const logger = new Logger({ verbosity: 'debug' });
        logger.on('beforeLog', (entry) => ({ message: `redacted:${entry.message}` }));
        const spy = vi.spyOn(console, 'log').mockImplementation(() => {});

        await logger.info('original');

        expect(String(spy.mock.calls[0][0])).toContain('redacted:original');
    });

    it('la línea llega por un pipe cuando el proceso sale justo después', async () => {
        const result = await runChild(
            "import logger from './src/index.ts'; logger.info('PIPE-MARKER'); process.exit(0);",
        );

        expect(result.code).toBe(0);
        expect(result.stdout + result.stderr).toContain('PIPE-MARKER');
    }, 20000);
});
