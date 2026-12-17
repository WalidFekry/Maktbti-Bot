import { redactSecrets } from './error_handling.js';

const MAX_LOGS = 150;
const logRing = [];
let installed = false;

function formatArgs(args) {
    return args
        .map((a) => {
            if (typeof a === 'string') return a;
            if (a instanceof Error) return a.message || String(a);
            try {
                return JSON.stringify(a);
            } catch {
                return String(a);
            }
        })
        .join(' ');
}

function pushLog(level, args) {
    const line = redactSecrets(formatArgs(args)).slice(0, 600);
    logRing.push({
        time: new Date().toISOString(),
        level,
        message: line,
    });
    if (logRing.length > MAX_LOGS) {
        logRing.shift();
    }
}

export function installLogBuffer() {
    if (installed) return;
    installed = true;

    const origLog = console.log.bind(console);
    const origWarn = console.warn.bind(console);
    const origError = console.error.bind(console);

    console.log = (...args) => {
        pushLog('info', args);
        origLog(...args);
    };
    console.warn = (...args) => {
        pushLog('warn', args);
        origWarn(...args);
    };
    console.error = (...args) => {
        pushLog('error', args);
        origError(...args);
    };
}

export function getRecentLogs(limit = 100) {
    return logRing.slice(-Math.min(limit, MAX_LOGS)).reverse();
}

export function clearLogs() {
    logRing.length = 0;
}
