/**
 * Minimal pino browser shim.
 * Provides a no-op logger compatible with pino's API surface
 * used by @aztec/bb.js in the browser.
 */
const noop = () => {};
const levels = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'];

function createLogger() {
  const logger = {
    level: 'info',
    child: () => createLogger(),
    setBindings: noop,
    flush: noop,
    isLevelEnabled: () => false,
  };
  for (const level of levels) {
    logger[level] = noop;
  }
  return logger;
}

export function pino() {
  return createLogger();
}

pino.levels = {
  values: { trace: 10, debug: 20, info: 30, warn: 40, error: 50, fatal: 60 },
  labels: { 10: 'trace', 20: 'debug', 30: 'info', 40: 'warn', 50: 'error', 60: 'fatal' },
};

export default pino;
