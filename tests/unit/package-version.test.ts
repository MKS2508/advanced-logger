import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { PACKAGE_VERSION } from '../../src/constants.js';

describe('PACKAGE_VERSION', () => {
    it('matches the version in package.json', () => {
        const manifest = JSON.parse(
            readFileSync(new URL('../../package.json', import.meta.url), 'utf8')
        ) as { version: string };

        expect(PACKAGE_VERSION).toBe(manifest.version);
    });
});
