/** True in a browser (a `window` global exists), false in Node. */
export const isBrowserEnvironment = (): boolean => typeof (globalThis as any).window !== 'undefined';

/**
 * Short, deterministic hash of `text` (base 36), for SVG ids built from their content:
 * the same content always gives the same id, so output stays stable between runs.
 */
export const hashString = (text: string): string => {
    let hash = 0;
    for (let i = 0; i < text.length; i++) {
        hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
    }
    return Math.abs(hash).toString(36);
};

/**
 * Decodes image bytes (an SVG file) as UTF-8 text. Uses TextDecoder, which browsers and
 * Node both have, because `Buffer` exists only in Node.
 */
export const bytesToText = (bytes: Buffer | ArrayBuffer): string =>
    new TextDecoder('utf-8').decode(bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes);

/**
 * Encodes image bytes as base64, for a data URI. Uses btoa, which browsers and Node both
 * have, because `Buffer` exists only in Node. Works in chunks: spreading a large array
 * into one String.fromCharCode call overflows the call stack.
 */
export const bytesToBase64 = (bytes: Buffer | ArrayBuffer): string => {
    const view = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes;
    const CHUNK = 0x8000;
    let binary = '';
    for (let i = 0; i < view.length; i += CHUNK) {
        binary += String.fromCharCode(...view.subarray(i, i + CHUNK));
    }
    return btoa(binary);
};

export const getFrameTextSize = (configSize: number, textLength: number) => {
    let factor;

    if (textLength >= 0 && textLength <= 12) {
        factor = 10;
    } else if (textLength <= 16) {
        factor = 13;
    } else if (textLength <= 20) {
        factor = 16;
    } else if (textLength <= 24) {
        factor = 17;
    }  else if (textLength <= 27) {
        factor = 19;
    } else if (textLength <= 30) {
        factor = 20;
    } else {
        throw new Error('Frame text should be between 0 to 30 characters')
    }
    return configSize / factor;
};

export const getLengthOfLongestText = (text: string | undefined) => {
    const textLineMaxLength = text ? text.split('\n').map(value => value.trim())
                .reduce((max, line) => Math.max(max, line.length), 0) : 7;

    return textLineMaxLength;
}