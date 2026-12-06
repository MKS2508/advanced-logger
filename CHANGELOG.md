# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.19.0] - 2026-12-07

### ✨ Added

- **Shutdown de un CLI en `./node`** — `installShutdownHandlers()` conecta `SIGINT`/`SIGTERM` a un shutdown limpio: drena el logger y sale con el código que la shell espera (130 / 143). `drain` y `exit` son inyectables; el helper devuelve una función que quita los handlers otra vez. `signalExitCode(signal)` da el código de una señal.

### 🐛 Fixed

- **La salida de un CLI ya no se pierde con `process.exit()`.** `Logger.log()` esperaba al pipeline de hooks `beforeLog` *antes* de escribir en consola y de despachar a los transports: ese `await` retrasa la escritura un microtask, así que un `logger.info(...)` seguido de `process.exit()` se llevaba la línea por delante (medido: por un pipe, la salida no llegaba). Ahora, si no hay hooks `beforeLog` registrados, la escritura ocurre en el tick del caller. Con hooks registrados el comportamiento sigue siendo el documentado (async, el hook muta el mensaje).

### 📚 Docs

- `transports.md` — tabla de `flushTransports()` vs `closeTransports()` vs `cleanup()` (qué pasa con el resto del estado) y la receta de un CLI.
- `cli.md` — «Ciclo de vida de un CLI»: los dos finales (abrupto y por señal) y los tres drenados.
- `node.md` — el subpath `./node` ya no está vacío: documenta el helper de shutdown.

## [Unreleased]

### ✨ Added

- **OTLP Transport (SigNoz / OpenTelemetry)** — `OtlpTransport` envía logs a cualquier backend OTLP/HTTP con payload spec-compliant (`resourceLogs` → `scopeLogs` → `logRecords`). POST a `<endpoint>/v1/logs`. La ingestion key se lee de la env var indicada en `ingestKeyEnvVar` — nunca hardcodeada ni serializada.
- **Log context (MDC)** — `withContext()`, `child()`, `clearContext()`, `getContext()`, `setResource()`. El contexto se mergea en `TransportRecord.attributes` de cada log.
- **Nivel `trace`** — nuevo nivel más bajo (`trace: -1`, OTel TRACE severity 1-4). `LogLevel` ahora es `'trace' | 'debug' | 'info' | 'warn' | 'error' | 'critical'`.
- **Campos OTel en `TransportRecord`** — `severityNumber`, `severityText`, `traceId`, `spanId`, `attributes`, `resource` (mapeo 1:1 a OTLP `logRecords`).
- **Registry de transports por string** — `target: 'console' | 'file' | 'http' | 'otlp'` resuelve vía built-in registry. Custom via `transportManager.register()`.
- **CLI primitives** — `step()`, `spinner()`, `box()`, `cliTable()`, `header()`, `divider()`, `blank()`, `setCLILevel()`.

### 💥 Changed

- **`log()` family retorna `Promise<void>`** — awaitea los hooks `beforeLog`. Fire-and-forget sigue funcionando; `await` recomendable cuando los hooks mutan el mensaje.
- **`beforeLog` hook awaited síncronamente** — redacción/enriquecimiento reflejados antes del emit.
- **`FileTransport`** — escritura async con `fs.promises.appendFile` (antes sync bloqueante), bounded buffer con drop-oldest, sanitización de path, fallback a `localStorage` en browser.
- **`HttpTransport`** — status-based retry (solo errores recuperables), bounded buffer (sin OOM), retry con backoff exponencial.
- **Default export lazy** — proxy que se inicializa al primer uso.
- **`ScopedLogger` por delegación** — no hereda de `Logger` (~50-100x menos memoria).

### 🐛 Fixed

- `ScopedLogger.trace()` emitía como `debug` + `console.trace()` suelto (level incorrecto, double-log, bypass de `outputMode`, filtrado roto) → ahora emite como `trace`.
- `HookManager` guard de re-entrancia en `onError` (`MAX_ONERROR_DEPTH = 5`).
- Unhandled rejection en `TransportManager.write()` → ahora surfaceado vía `console.error`.
- `cleanup()` ahora hace drain completo de transports + reset de estado interno.
- Mutaciones del hook `beforeLog` se respetaban (async fire-and-forget vs sync `log()`).

### 🗑️ Removed

- `FileLogHandler`, `RemoteLogHandler`, `AnalyticsLogHandler`, `ExportLogHandler` — reemplazados por el sistema de transports (`FileTransport` / `HttpTransport` / `OtlpTransport` + `addTransport()`).
