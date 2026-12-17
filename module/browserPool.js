import puppeteer from 'puppeteer';
import getPuppeteerLaunchOptions from './puppeteerConfig.js';
import { loadConfig, onConfigChanged } from './configStore.js';
import { reportCriticalError } from './healthMonitor.js';

const MAX_CONCURRENT_PAGES = 1;
const MAX_QUEUE_SIZE = 25;
const IDLE_TIMEOUT_MS = 5 * 60 * 1000;
const QUEUE_WAIT_TIMEOUT_MS = 25_000;

let browserInstance = null;
let launchPromise = null;
let activePages = 0;
let idleTimer = null;
const waitQueue = [];

function clearIdleTimer() {
    if (idleTimer) {
        clearTimeout(idleTimer);
        idleTimer = null;
    }
}

function scheduleIdleClose() {
    clearIdleTimer();
    if (activePages > 0 || waitQueue.length > 0 || !browserInstance) return;
    idleTimer = setTimeout(async () => {
        if (activePages === 0 && waitQueue.length === 0 && browserInstance) {
            await closeBrowserPool();
        }
    }, IDLE_TIMEOUT_MS);
    if (typeof idleTimer.unref === 'function') idleTimer.unref();
}

async function getBrowser(executablePath) {
    if (browserInstance && browserInstance.connected) {
        return browserInstance;
    }
    if (launchPromise) {
        return launchPromise;
    }

    const opts = getPuppeteerLaunchOptions(executablePath ?? loadConfig()?.executablePath);
    launchPromise = puppeteer
        .launch(opts)
        .then((browser) => {
            browserInstance = browser;
            browser.on('disconnected', () => {
                if (browserInstance === browser) {
                    browserInstance = null;
                }
            });
            return browser;
        })
        .catch((err) => {
            reportCriticalError('Chromium / Puppeteer Launch', err, 30 * 60 * 1000);
            throw err;
        })
        .finally(() => {
            launchPromise = null;
        });

    return launchPromise;
}

function acquireSlot() {
    if (activePages < MAX_CONCURRENT_PAGES) {
        activePages += 1;
        clearIdleTimer();
        return Promise.resolve();
    }
    if (waitQueue.length >= MAX_QUEUE_SIZE) {
        return Promise.reject(new Error('Puppeteer render queue is full; please try again shortly.'));
    }
    return new Promise((resolve, reject) => {
        let timer = null;
        const entry = () => {
            if (timer) clearTimeout(timer);
            resolve();
        };
        timer = setTimeout(() => {
            const idx = waitQueue.indexOf(entry);
            if (idx !== -1) waitQueue.splice(idx, 1);
            reject(new Error('Puppeteer render queue wait timed out; please try again shortly.'));
        }, QUEUE_WAIT_TIMEOUT_MS);
        if (typeof timer.unref === 'function') timer.unref();
        waitQueue.push(entry);
    });
}

function releaseSlot() {
    if (waitQueue.length > 0) {
        const next = waitQueue.shift();
        next();
        return;
    }
    activePages = Math.max(0, activePages - 1);
    scheduleIdleClose();
}

/**
 * Executes a rendering task using a fresh Page from the shared Puppeteer browser pool.
 * Enforces bounded concurrency and guarantees page closure.
 * @template T
 * @param {(page: import('puppeteer').Page) => Promise<T>} taskFn
 * @param {string} [executablePath]
 * @returns {Promise<T>}
 */
export async function withPage(taskFn, executablePath) {
    await acquireSlot();
    let page = null;
    try {
        const browser = await getBrowser(executablePath);
        page = await browser.newPage();
        return await taskFn(page);
    } finally {
        if (page) {
            try { await page.close(); } catch { /* ignore */ }
        }
        releaseSlot();
    }
}

/**
 * Cleanly closes the shared Chromium instance (for idle cleanup or graceful shutdown).
 */
export async function closeBrowserPool() {
    clearIdleTimer();
    const browser = browserInstance;
    browserInstance = null;
    if (browser) {
        try { await browser.close(); } catch { /* ignore */ }
    }
}

onConfigChanged((_next, patch) => {
    if (patch && 'executablePath' in patch) {
        closeBrowserPool().catch(() => {});
    }
});
