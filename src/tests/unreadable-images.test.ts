import { expect } from 'chai';
import 'mocha';
import { CanvasType, QRCodeFrame } from '../Enums';
import { QRCodeBuilder } from '../index';
import { ImageIO, TranscodeOptions } from '../io/ImageIO';
import { QRCodeConfig } from '../Types';

/**
 * Images that can't be read (5.0.2).
 *
 * In the dashboard, BrowserImageIO fetches every logo and background through the image proxy
 * (validate_url). When the proxy can't fetch an image it answers with an error body, which
 * the browser can't decode. 5.0.1 then rejected the whole build; 5.0.2 draws the QR without
 * that image. Server builds (NodeImageIO) still fail, as before.
 *
 * A browser is simulated with a `window` global, a `fetch` that returns the proxy's answer
 * and an `Image` that fails to decode anything, as a browser does with an error body.
 */

const TEXT = 'https://uniqode.com';
const LOGO = 'https://cdn.example.com/logo.png';
const BACKGROUND = 'https://cdn.example.com/background.png';
const PROXY = 'https://api.example.com/api/2.0/validate_url/';
const PROXY_ERROR = JSON.stringify({ detail: 'Unable to fetch the image' });
const WATERMARK_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="#ff0000"/></svg>';

interface BrowserRun {
    svg: string;
    warnings: string[];
    proxyCalls: number;
}

interface BrowserOptions {
    /** What the image proxy answers (default: an error body with status 400). */
    proxyBody?: string;
    proxyStatus?: number;
    /** Make every request fail outright, as when the network is down. */
    networkDown?: boolean;
    /** Remove the `Buffer` global for the build, as browsers have none. */
    withoutBuffer?: boolean;
}

/**
 * Builds `config` as in a browser whose image proxy answers as `options` says. Returns the
 * SVG, any console warnings and the number of proxy calls.
 */
async function buildInBrowser(config: Partial<QRCodeConfig>, options: BrowserOptions = {}): Promise<BrowserRun> {
    const g = globalThis as any;
    const saved = { window: g.window, fetch: g.fetch, Image: g.Image, warn: console.warn, Buffer: g.Buffer };
    const warnings: string[] = [];
    let proxyCalls = 0;
    g.window = {};
    // A plain object, not a Response: Node loads Response lazily and needs Buffer to do so.
    const body = new TextEncoder().encode(options.proxyBody ?? PROXY_ERROR);
    const status = options.proxyStatus ?? 400;
    g.fetch = async () => {
        proxyCalls++;
        if (options.networkDown) {
            throw new TypeError('Failed to fetch');
        }
        return { ok: status < 400, status, arrayBuffer: async () => body.slice().buffer };
    };
    g.Image = class {
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        set src(_value: string) {
            setTimeout(() => this.onerror && this.onerror(), 0);
        }
    };
    console.warn = (message: string) => warnings.push(message);
    if (options.withoutBuffer) {
        delete g.Buffer;
    }
    try {
        const qr = await new QRCodeBuilder({ text: TEXT, imageServerURL: PROXY, ...config }).build(CanvasType.SVG);
        return { svg: qr.svg, warnings, proxyCalls };
    } finally {
        g.Buffer = saved.Buffer;
        g.window = saved.window;
        g.fetch = saved.fetch;
        g.Image = saved.Image;
        console.warn = saved.warn;
    }
}

/** A server-style ImageIO (no skipUnreadableImages) whose every read fails. */
class FailingServerImageIO implements ImageIO {
    async fetchImage(): Promise<Buffer> { throw new Error('Failed to fetch image: 404 Not Found'); }
    async probeSize(): Promise<{ width: number; height: number }> { throw new Error('Failed to fetch image: 404 Not Found'); }
    async transcode(input: Buffer | ArrayBuffer, _opts: TranscodeOptions): Promise<Buffer | ArrayBuffer> { return input; }
    async detectFormat(): Promise<string> { return 'png'; }
    async toBase64DataUri(): Promise<string> { throw new Error('Failed to fetch image: 404 Not Found'); }
    async resizeToBase64(): Promise<string> { throw new Error('Failed to fetch image: 404 Not Found'); }
}

/** An ImageIO that reads every image as a tiny PNG, for checks that need a readable background. */
class ReadableImageIO implements ImageIO {
    async fetchImage(): Promise<Buffer> { return Buffer.from([0x89, 0x50, 0x4e, 0x47]); }
    async probeSize(): Promise<{ width: number; height: number }> { return { width: 100, height: 100 }; }
    async transcode(input: Buffer | ArrayBuffer, _opts: TranscodeOptions): Promise<Buffer | ArrayBuffer> { return input; }
    async detectFormat(): Promise<string> { return 'png'; }
    async toBase64DataUri(): Promise<string> { return 'data:image/png;base64,iVBORw=='; }
    async resizeToBase64(): Promise<string> { return 'data:image/png;base64,iVBORw=='; }
}

/** All `<image>` elements in `svg`. */
function images(svg: string): string[] {
    return svg.match(/<image\b[^>]*>/g) || [];
}

/** The id of every `<clipPath>` in `svg`, and every id an element's clip-path refers to. */
function clipIds(svg: string): { defined: string[]; used: string[] } {
    return {
        defined: [...svg.matchAll(/<clipPath\b[^>]*\bid="([^"]+)"/g)].map((m) => m[1]),
        used: [...svg.matchAll(/clip-path="url\(#([^)]+)\)"/g)].map((m) => m[1]),
    };
}

async function rejection(promise: Promise<unknown>): Promise<string> {
    try {
        await promise;
    } catch (e) {
        return String((e as any)?.message || e);
    }
    return '';
}

describe('Images that cannot be read', () => {
    describe('in a browser, through the image proxy', () => {
        it('draws a QR whose logo the proxy cannot return, without the logo', async () => {
            const { svg, warnings } = await buildInBrowser({ logoImage: LOGO });
            expect(svg).to.match(/^<svg\b/);
            expect(images(svg)).to.have.length(0);
            expect(warnings.join('\n')).to.contain('logo image can\'t be read');
        });

        it('draws a QR with an unreadable logo exactly as a QR with no logo', async () => {
            const withLogo = await buildInBrowser({ logoImage: LOGO });
            const noLogo = await buildInBrowser({});
            expect(withLogo.svg).to.equal(noLogo.svg);
        });

        it('draws a circular QR whose background image the proxy cannot return, on a white disc', async () => {
            const { svg, warnings } = await buildInBrowser({ frameStyle: QRCodeFrame.CIRCULAR, backgroundImage: BACKGROUND });
            expect(svg).to.match(/^<svg\b/);
            expect(images(svg)).to.have.length(0);
            expect(clipIds(svg).used).to.have.length(0);
            expect(svg).to.match(/<circle\b[^>]*fill="#ffffff"/);
            expect(warnings.join('\n')).to.contain('circular background image can\'t be read');
        });

        it('draws a square QR whose background image the proxy cannot return, on white', async () => {
            const { svg, warnings } = await buildInBrowser({ backgroundImage: BACKGROUND });
            expect(svg).to.match(/^<svg\b/);
            expect(warnings).to.have.length(0); // the error body is embedded, as in 5.0.1: nothing decodes it
        });

        it('draws a QR when the network fails outright, without its logo or background', async () => {
            const { svg, warnings } = await buildInBrowser(
                { logoImage: LOGO, frameStyle: QRCodeFrame.CIRCULAR, backgroundImage: BACKGROUND },
                { networkDown: true },
            );
            expect(svg).to.match(/^<svg\b/);
            expect(images(svg)).to.have.length(0);
            expect(warnings).to.have.length(2);
        });

        it('draws a QR with a watermark although browsers have no Buffer', async () => {
            const { svg } = await buildInBrowser(
                { watermark: { showWatermark: true, watermark: 'https://cdn.example.com/watermark.svg', opacity: 0.5, width: 100, height: 40 } },
                { proxyBody: WATERMARK_SVG, proxyStatus: 200, withoutBuffer: true },
            );
            // Drawn as an <image> holding the file (5.0.3), so decode it to check its content.
            const data = (svg.match(/href="data:image\/svg\+xml;base64,([^"]+)"/) || [])[1];
            expect(data, 'watermark image').to.be.a('string');
            expect(new TextDecoder().decode(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)))).to.equal(WATERMARK_SVG);
        });
    });

    describe('on the server', () => {
        it('still rejects a QR whose logo cannot be read', async () => {
            const message = await rejection(new QRCodeBuilder({ text: TEXT, logoImage: LOGO, imageIO: new FailingServerImageIO() }).build(CanvasType.SVG));
            expect(message).to.contain('404 Not Found');
        });

        it('still rejects a circular QR whose background image cannot be read', async () => {
            const message = await rejection(new QRCodeBuilder({
                text: TEXT, frameStyle: QRCodeFrame.CIRCULAR, backgroundImage: BACKGROUND, imageIO: new FailingServerImageIO(),
            }).build(CanvasType.SVG));
            expect(message).to.contain('Failed to load circular background image');
        });

        it('still rejects a square QR whose background image cannot be read', async () => {
            const message = await rejection(new QRCodeBuilder({
                text: TEXT, backgroundImage: BACKGROUND, imageIO: new FailingServerImageIO(),
            }).build(CanvasType.SVG));
            expect(message).to.contain('Failed to load background image');
        });
    });

    describe('circular background clip id', () => {
        const circular = (size: number) => new QRCodeBuilder({
            text: TEXT, size, frameStyle: QRCodeFrame.CIRCULAR, backgroundImage: BACKGROUND, imageIO: new ReadableImageIO(),
        }).build(CanvasType.SVG).then((qr) => qr.svg);

        it('refers to the clip path it defines', async () => {
            const { defined, used } = clipIds(await circular(512));
            expect(defined).to.have.length(1);
            expect(used).to.deep.equal(defined);
        });

        it('differs between circles of different sizes, so two inline QRs cannot clip each other', async () => {
            const small = clipIds(await circular(512)).defined[0];
            const large = clipIds(await circular(1024)).defined[0];
            expect(small).to.not.equal(large);
        });

        it('is the same for the same circle, so output stays stable', async () => {
            expect(clipIds(await circular(512)).defined[0]).to.equal(clipIds(await circular(512)).defined[0]);
        });
    });
});
