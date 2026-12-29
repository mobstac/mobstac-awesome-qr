import * as fs from 'fs';
import * as path from 'path';
import { ImageIO, TranscodeOptions } from './ImageIO';

/**
 * FileSystemImageIO — filesystem-based ImageIO for build-time / CLI scripts.
 *
 * No network calls, no sharp, no probe-image-size.
 * Reads images only from inside a configurable base directory. Every path,
 * including one with a leading `/`, is joined onto the base directory (as in
 * earlier releases), so `/logos/a.svg` reads `<baseDir>/logos/a.svg`.
 * `../` escapes, sibling-prefix directories and symlinks that point outside the
 * base are rejected.
 * SVG dimensions extracted via regex; raster probing returns a configurable default.
 * Callers must supply pre-sized images — transcode does not resize.
 */
export class FileSystemImageIO implements ImageIO {
    private baseDir: string;
    private defaultSize: { width: number; height: number };

    /**
     * @param baseDir Directory images are read from. Resolved against the current working
     *   directory, so `''` means the current directory.
     */
    constructor(baseDir: string, defaultSize: { width: number; height: number } = { width: 200, height: 200 }) {
        this.baseDir = baseDir;
        this.defaultSize = defaultSize;
    }

    /** True when `target` is `base` or lies beneath it (no `..` segment, not on another root). */
    private static isInside(base: string, target: string): boolean {
        const rel = path.relative(base, target);
        return rel === '' || !(rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel));
    }

    private isDataUri(url: string): boolean {
        return url.startsWith('data:');
    }

    private readUrl(url: string): Buffer {
        if (this.isDataUri(url)) {
            const comma = url.indexOf(',');
            return Buffer.from(url.slice(comma + 1), 'base64');
        }
        const base = path.resolve(this.baseDir);
        // path.join, not path.resolve: a leading `/` stays under base, as before.
        const resolved = path.join(base, url);
        if (!FileSystemImageIO.isInside(base, resolved)) {
            throw new Error('FileSystemImageIO: path escapes base directory');
        }
        // Compare real paths too, so a symlink inside base cannot point outside it, and
        // read the real path that was checked. realpathSync throws ENOENT for a missing
        // file or a dangling symlink, so there is no unchecked fallback to readFileSync.
        const realBase = fs.realpathSync(base);
        const target = fs.realpathSync(resolved);
        if (!FileSystemImageIO.isInside(realBase, target)) {
            throw new Error('FileSystemImageIO: path escapes base directory');
        }
        return fs.readFileSync(target);
    }

    async fetchImage(url: string): Promise<Buffer> {
        return this.readUrl(url);
    }

    async probeSize(input: Buffer | ArrayBuffer | string): Promise<{ width: number; height: number }> {
        const buf = typeof input === 'string' ? this.readUrl(input) : Buffer.from(input as ArrayBuffer);
        const str = buf.slice(0, 4096).toString('utf8');
        const wm = str.match(/width="(\d+)"/);
        const hm = str.match(/height="(\d+)"/);
        if (wm && hm) return { width: +wm[1], height: +hm[1] };
        const vb = str.match(/viewBox="[^"]*\s(\d+(?:\.\d+)?)\s(\d+(?:\.\d+)?)"/);
        if (vb) return { width: Math.round(+vb[1]), height: Math.round(+vb[2]) };
        return { ...this.defaultSize };
    }

    async transcode(input: Buffer | ArrayBuffer, opts: TranscodeOptions): Promise<Buffer> {
        if (opts.width || opts.height) {
            throw new Error(
                'FileSystemImageIO does not support image resizing. ' +
                'Pass pre-sized images or use NodeImageIO with sharp installed.'
            );
        }
        return input instanceof Buffer ? input : Buffer.from(input);
    }

    async detectFormat(input: Buffer | ArrayBuffer): Promise<string> {
        const buf = input instanceof Buffer ? input : Buffer.from(input);
        if (buf[0] === 0x89 && buf[1] === 0x50) return 'png';
        if (buf[0] === 0xFF && buf[1] === 0xD8) return 'jpeg';
        if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
            buf.length > 11 && buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50) return 'webp';
        if (buf[0] === 0x47 && buf[1] === 0x49) return 'gif';
        const str = buf.slice(0, 256).toString('utf8').trim();
        if (str.startsWith('<svg') || str.startsWith('<?xml')) return 'svg+xml';
        return 'png';
    }

    async toBase64DataUri(url: string): Promise<string> {
        if (this.isDataUri(url)) return url;
        const buf = this.readUrl(url);
        const fmt = await this.detectFormat(buf);
        const mime = fmt === 'svg+xml' ? 'image/svg+xml' : `image/${fmt}`;
        return `data:${mime};base64,${buf.toString('base64')}`;
    }

    async resizeToBase64(input: Buffer | ArrayBuffer, _width: number, _height: number): Promise<string> {
        const buf = input instanceof Buffer ? input : Buffer.from(input);
        const fmt = await this.detectFormat(buf);
        const mime = fmt === 'svg+xml' ? 'image/svg+xml' : `image/${fmt}`;
        return `data:${mime};base64,${buf.toString('base64')}`;
    }
}
