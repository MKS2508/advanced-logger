/**
 * Hijo de `stream-mode-no-stdout.test.ts`: llama a todos los métodos públicos
 * que emiten algo, cada uno con su marca `M-<método>`. El test mira los dos
 * pipes del proceso, que es la única forma de ver un `console.*` escapado.
 *
 * argv[2]: `stderr` (outputMode de serie) o `custom` (writer propio a stderr).
 */
import { Logger } from '../../src/Logger.js';

const mode = process.argv[2] === 'custom' ? 'custom' : 'stderr';

const log = new Logger({
    verbosity: 'trace',
    enableColors: false,
    enableTimestamps: true,
    enableStackTrace: false,
    outputMode: mode,
    ...(mode === 'custom'
        ? { outputWriter: { write: (message: string) => { process.stderr.write(`${message}\n`); } } }
        : {})
});

log.trace('M-trace');
log.debug('M-debug');
log.info('M-info', { k: 'M-info-arg' });
log.warn('M-warn');
log.error('M-error');
log.critical('M-critical');
await log.success('M-success');

log.scope('S').info('M-scope');
log.component('C').warn('M-component');
log.api('A').error('M-api');
log.child({ requestId: 'r1' }).info('M-child');
log.badges(['B']).info('M-badges');
log.logWithBindings({ b: 1 }, 'info', 'M-bindings');

await log.fault({ code: 'M_FAULT', message: 'M-fault' });
await log.scope('S').fault({ code: 'M_SCOPED_FAULT', message: 'M-scoped-fault' });

log.table([{ k: 'M-table' }]);
log.table([{ a: 'M-table-cols', b: 'hidden' }], ['a']);

log.group('M-group');
log.info('M-in-group');
log.group('M-group-collapsed', true);
log.table([{ k: 'M-table-in-group' }]);
log.groupEnd();
log.groupEnd();

log.time('M-time');
log.timeEnd('M-time');
log.timeEnd('M-time-missing');

log.step(1, 2, 'M-step');
log.header('M-header', 'M-subheader');
log.divider();
log.blank();
log.box('M-box', { title: 'M-box-title' });
log.cliTable([{ k: 'M-clitable' }]);

const spinner = log.spinner('M-spinner');
spinner.start();
spinner.succeed('M-spinner-done');

log.logWithSVG('M-svg');
log.logAnimated('M-animated');
log.showBanner();
log.setTheme('neon');
log.event('M-event');
log.startSpan('M-span').end();

await log.flushTransports();
