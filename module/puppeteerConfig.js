/**
 * Builds standardized Puppeteer launch options for headless rendering.
 * @param {string} [executablePath] - Optional custom browser executable path.
 * @param {string[]} [extraArgs] - Additional Chromium CLI flags.
 * @returns {import('puppeteer').LaunchOptions}
 */
export default function getPuppeteerLaunchOptions(executablePath, extraArgs = []) {
    return {
        headless: true,
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-accelerated-2d-canvas',
            '--disable-gpu',
            ...extraArgs,
        ],
        executablePath,
    };
}
