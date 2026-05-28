import fs from "fs";
import path from "path";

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
  const msg = formatMessage(level, message, meta);
  process.stdout.write(msg);
  
  fs.appendFileSync(logFile, msg);
  if (level === "ERROR") {
    fs.appendFileSync(errorFile, msg);
  }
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
