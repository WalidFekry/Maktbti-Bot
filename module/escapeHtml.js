/**
 * Escapes HTML special characters to prevent HTML injection in templates and Telegram HTML messages.
 * @param {string|number|undefined|null} value - The value to escape.
 * @returns {string}
 */
export default function escapeHtml(value) {
    if (value === undefined || value === null) return '';
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
