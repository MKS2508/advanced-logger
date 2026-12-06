---
layout: default
title: Node
permalink: /node/
---

# Node

El subpath `@mks2508/better-logger/node` es el sitio de lo **Node-only**: existe como plaza de aterrizaje para features que no pueden vivir en el bundle default (cross-runtime) sin contaminarlo.

## Estado actual

Desde **0.19.0** `./node` expone el **shutdown de un CLI**:

```typescript
import { installShutdownHandlers, signalExitCode } from '@mks2508/better-logger/node';

installShutdownHandlers();
// SIGINT (Ctrl-C) / SIGTERM → drena el logger y sale con 130 / 143
```

- `installShutdownHandlers(options?)` — conecta `SIGINT`/`SIGTERM` a un shutdown limpio: drena los transports (`logger.cleanup()` por defecto) y sale con el código que la shell espera para esa señal (128 + número de señal). `drain` y `exit` son inyectables, y devuelve una función que quita los handlers otra vez.
- `signalExitCode(signal)` — el código de salida de una señal: 130 para `SIGINT`, 143 para `SIGTERM`.

Por qué existe: el logger escribe por un pipeline asíncrono, así que los bytes salen del proceso un tick después de la llamada que los produjo. Un Ctrl-C durante una llamada larga mataba el proceso donde estaba y con él las líneas de log ya escritas. El helper drena antes de salir.

## Por que existe

F6.2 (consolidación de bridges y dead-surface trim) eliminó los exports Node-específicos anteriores que no justificaban quedarse: helpers de `BufferWriter`, variantes de file capture que duplicaban `FileTransport`, etc. Lo que quedó se fusionó en `./transports` (`File`, `Http`, `Otlp`).

`./node` es el punto de entrada para lo que **venga después** y tenga sentido Node-only:

- File-based log capture con rotación `fs`-backed (`logrotate`-style streams).
- Integración con `process.stdout`/`stderr` crudos para escenarios donde `console` está monkey-patched.
- Pipes a `net.Socket` o `dgram` para log shipping sin HTTP.
- Workers / `worker_threads` log routing.

Mantener lo Node-only aquí es preferible a filtrarlo en el bundle default — preserva el dual runtime (browser + Node) sin pagar peso extra en builds browser.

## Alternativas actuales

Hoy toda la funcionalidad Node-compatible vive en el entry default o en `./transports`:

| Necesidad | Usar |
|-----------|------|
| Logger cross-runtime (browser + Node) | [`@mks2508/better-logger`](./index.md) (entry default) |
| File logging con rotation / buffer | [`./transports`](./transports/) → `FileTransport` |
| Ingestion HTTP con retry y backoff | [`./transports`](./transports/) → `HttpTransport` |
| OTLP → SigNoz / collector OTLP/HTTP | [`./transports`](./transports/) → `OtlpTransport` |
| Spinners, boxes, tables para scripts CLI | [`./playground`](./playground/) |

```typescript
// El entry default funciona en Node sin configuración extra
import logger from '@mks2508/better-logger';
logger.info('Node process started');

// Transports Node-specific sí requieren subpath
import { FileTransport, OtlpTransport } from '@mks2508/better-logger/transports';

logger.addTransport({
  target: new FileTransport({ destination: 'logs/app.log' })
});
```

El entry default detecta el runtime y adapta el rendering automáticamente: ANSI para terminales Node, CSS `%c` para DevTools del browser. No hace falta subpath separado para "modo Node".

## Si necesitas algo Node-only

Si tienes un caso de uso Node-específico que no encaje en `./transports` (rotación custom, pipes a `net`, integración con `worker_threads`, lo que sea), abre un [issue](https://github.com/MKS2508/advanced-logger/issues) describiendo el caso. Las features que aterricen en `./node` necesitan justificación por **separación clara** de los subpaths ya existentes — duplicar lo que ya hace `./transports` no es razón suficiente.

## Referencia API

- [`Logger`](../api/index/classes/Logger.md) — entry default cross-runtime
- [`FileTransport`](../api/transports-module/classes/FileTransport.md) · [`HttpTransport`](../api/transports-module/classes/HttpTransport.md) · [`OtlpTransport`](../api/transports-module/classes/OtlpTransport.md) — transports Node-specific en `./transports`
- [Volver al inicio](./index.md)
