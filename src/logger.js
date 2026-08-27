export function createLogger(options = {}) {
  const silent = Boolean(options.silent);
  const sink = typeof options.sink === "function" ? options.sink : null;

  function emit(level, message, meta) {
    if (silent) return;
    const timestamp = new Date().toISOString();
    const extra = meta ? ` ${JSON.stringify(meta)}` : "";
    const line = `[${timestamp}] [${level}] ${message}${extra}`;
    if (sink) {
      sink(level, line);
      return;
    }
    if (level === "ERROR") {
      console.error(line);
    } else if (level === "WARN") {
      console.warn(line);
    } else {
      console.log(line);
    }
  }

  return Object.freeze({
    info: (message, meta) => emit("INFO", message, meta),
    warn: (message, meta) => emit("WARN", message, meta),
    error: (message, meta) =>
      emit(
        "ERROR",
        message,
        meta instanceof Error ? { message: meta.message, stack: meta.stack } : meta
      ),
  });
}

export const logger = createLogger();
