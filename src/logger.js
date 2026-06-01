import fs from "fs";
import path from "path";
import { run } from "./db.js";

// Ensure logs directory exists
const logDir = "logs";
if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir);
}

const logFile = path.join(logDir, "app.log");
const errorFile = path.join(logDir, "error.log");

function formatMessage(level, message, meta) {
  const timestamp = new Date().toISOString();
  const metaStr = meta ? ` ${JSON.stringify(meta)}` : "";
  return `[${timestamp}] [${level}] ${message}${metaStr}\n`;
}

function writeLog(level, message, meta) {
  const timestamp = new Date().toISOString();
  const msg = formatMessage(level, message, meta);
  process.stdout.write(msg);
  
  fs.appendFileSync(logFile, msg);
  if (level === "ERROR") {
    fs.appendFileSync(errorFile, msg);
  }

  // Asynchronously log to the database (PostgreSQL/SQLite) without blocking
  const metaStr = meta ? JSON.stringify(meta) : null;
  run(
    "INSERT INTO system_logs (level, message, meta, timestamp) VALUES (?, ?, ?, ?)",
    [level, message, metaStr, timestamp]
  ).catch(() => {
    // Silent catch to prevent infinite feedback loop if DB encounters errors
  });
}

export const logger = {
  info(message, meta) {
    writeLog("INFO", message, meta);
  },
  warn(message, meta) {
    writeLog("WARN", message, meta);
  },
  error(message, meta) {
    writeLog("ERROR", message, meta);
  }
};
