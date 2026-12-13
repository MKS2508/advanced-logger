/**
 * `outputMode: 'stderr'` / `'custom'` — ni un byte en stdout.
 *
 * Un servidor MCP por stdio usa stdout para el JSON-RPC: un byte de log ahí
 * rompe el protocolo. Medido en 0.20.0: con `custom` y un writer a stderr,
 * `table()` y `group()` seguían llamando a `console.table`/`console.group`
 * (182 y 13 bytes en stdout). Un spy sobre `console` no ve una escritura que
 * no pase por él, así que el test mira los pipes de un proceso hijo.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup } from '../setup.js';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CHILD = fileURLToPath(new URL('../fixtures/stream-mode-child.ts', import.meta.url));

// Resuelto al cargar: `cleanup()` borra PATH entre tests (ver cli-exit.test.ts).
const BUN_BINARY = resolveBun();
const BASE_PATH = process.env.PATH ?? '';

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

interface IPipes {
    stdout: Buffer;
    stderr: string;
    code: number | null;
}

function runChild(mode: 'stderr' | 'custom', env: Record<string, string>): Promise<IPipes> {
    return new Promise((resolveRun, rejectRun) => {
        const child = spawn(BUN_BINARY, [CHILD, mode], {
            cwd: REPO_ROOT,
            env: { PATH: BASE_PATH, ...env },
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        const out: Buffer[] = [];
        let stderr = '';
        child.stdout.on('data', (chunk: Buffer) => { out.push(chunk); });
        child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
        child.on('error', rejectRun);
        child.on('close', (code) => resolveRun({ stdout: Buffer.concat(out), stderr, code }));
    });
}

const MARKS = [
    'M-trace', 'M-debug', 'M-info', 'M-info-arg', 'M-warn', 'M-error', 'M-critical', 'M-success',
    'M-scope', 'M-component', 'M-api', 'M-child', 'M-badges', 'M-bindings',
    'M-fault', 'M-scoped-fault',
    'M-table', 'M-table-cols', 'M-group', 'M-in-group', 'M-group-collapsed', 'M-table-in-group',
    'M-time', 'M-time-missing',
    'M-step', 'M-header', 'M-box', 'M-clitable', 'M-spinner', 'M-spinner-done',
    'M-svg',
];

// Con TERM las primitivas CLI se renderizan; sin él caen al server fallback.
const ENVS: Array<[string, Record<string, string>]> = [
    ['TERM set', { TERM: 'xterm-256color' }],
    ['no TERM', {}],
];

afterEach(() => {
    cleanup();
});

describe.each(['stderr', 'custom'] as const)("outputMode '%s'", (mode) => {
    it.each(ENVS)('writes 0 bytes to stdout and every mark to stderr (%s)', async (_label, env) => {
        const { stdout, stderr, code } = await runChild(mode, env);

        expect(code).toBe(0);
        expect(stdout.length).toBe(0);
        for (const mark of MARKS) {
            expect(stderr, mark).toContain(mark);
        }
        expect(stderr).not.toContain('hidden');
        expect(stderr).not.toContain('%c');
        expect(stderr).not.toContain('\x1b[');
    }, 20_000);
});
