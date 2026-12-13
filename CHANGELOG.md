# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.21.0] - 2026-12-13

### ✨ Added

- **`outputMode: 'stderr'`** — todo el output en texto plano a `process.stderr`, ni un byte en stdout. Pensado para servidores MCP por stdio y CLIs cuyo stdout es un protocolo; equivale a `'custom'` con un writer a stderr.
- `OutputMode` y `OutputWriter` se exportan como tipos desde la entrada principal.

### 🐛 Fixed

- **`table()`, `group()` y `groupEnd()` respetan `outputMode: 'custom'`.** Seguían llamando a `console.table`/`console.group`/`console.groupEnd` y escribían en stdout. Ahora la tabla sale por el writer con `formatTablePlain` y el grupo como una línea más la indentación de los logs que contiene.
- En `'custom'`/`'stderr'` el writer ya no recibe el `%c` literal (cabecera de `table()`, `time()`/`timeEnd()`, banners de tema) y, con `enableColors: false`, tampoco códigos ANSI.
- Los argumentos extra de un log en modo `'custom'` se describen como en el resto del logger (JSON acotado, `code: message`) en vez de `[object Object]`.
- El `TerminalBridge` lee la config viva del logger: un `updateConfig({ outputMode })` posterior a la construcción ya se ve en `spinner()`.

### ⚠️ Migración

- Con `outputMode: 'custom'`, las primitivas CLI (`step`, `header`, `box`, `cliTable`…) llegan al `outputWriter` en vez de ir directas a `process.stderr`, y `logger.spinner()` devuelve el `NoopSpinner`.

## [0.20.0] - 2026-12-09

### ✨ Added

- **Correlación W3C de entrada y de salida** — `logger.withTraceparent(traceparent, fn)` adopta el `traceId` y el span padre de un header `traceparent` recibido, y `logger.traceparent()` devuelve el header saliente. Los spans y eventos creados dentro comparten esa traza en vez de abrir una nueva.
- **`logger.fault(fault)`** — puerta tipada para un fallo con forma `{ code, message, data?, cause? }`. El mensaje sale como `code: message` y `code`, `data` y la cadena de `cause` (hasta 5) viajan en `attributes` (`error.code`, `error.data`, `error.cause.N.*`). El tipo `FaultLike` es estructural: no hace falta importar ninguna librería de errores.
- **`operationId` en el record** — si el contexto trae `operationId` (o `runId`), el `TransportRecord` lo lleva en un campo propio y `OtlpTransport` lo manda como `operation.id`.
- `PACKAGE_VERSION` exportado desde `constants`.

### 🐛 Fixed

- **Un solo contexto por ejecución.** El MDC (`withContext`) y los spans vivían en dos `AsyncLocalStorage` sin identidad común. Ahora comparten un `RunContext`: anidar `span()` dentro de `withContext()` (o al revés) conserva las dos cosas.
- **Los hooks reciben el contexto y la identidad de traza.** El entry de `beforeLog`/`afterLog` lleva `context`, `correlationId`, `traceId`, `spanId` y `traceparent`, como ya anunciaban el tipo y la doc.
- **`logger.error(obj)` ya no imprime `[object Object]`.** Un primer argumento que no es string se describe de forma legible (`code: message`, `name: message` o JSON acotado) y el objeto se conserva como argumento.
- **`Span.fail(fault)`** conserva `error.code`, `error.data` y `error.cause`, con un status legible.
- **`child()` hereda transports, hooks y serializers del padre.** Antes un logger hijo no emitía a ninguna salida registrada en el padre.
- **`clearContext()`** limpia también los bindings de `child()`.
- **`success()` emite una sola línea**, un handler y un record (antes dos líneas de consola y dos handlers).
- El tag de `success()` ya no se queda pegado al siguiente log cuando el anterior se descartó por nivel.
- `table()`, `group()`, `groupEnd()`, `timeEnd()`, `logWithSVG()` y `logAnimated()` mandan `attributes` seguros para OTLP.
- `OtlpTransport` manda la versión real del paquete en `scope.version` (antes `5.1.0`) y descarta `traceId`/`spanId` inválidos.
- `trace()` devuelve la promesa del dispatch, como el resto de niveles.

### ⚠️ Migración

- Quien contara dos líneas o dos handlers por `success()` debe contar uno.
- Los transports y hooks de un `child()` ya no hay que volver a registrarlos.
- `ILogContextOptions.alsInstance` (interno) desaparece.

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
