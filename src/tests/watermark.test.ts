import { expect } from 'chai';
import 'mocha';
import { CanvasType } from '../Enums';
import { QRCodeBuilder } from '../index';
import { ImageIO, TranscodeOptions } from '../io/ImageIO';
import { bytesToBase64 } from '../Util';

/**
 * The watermark (5.0.3).
 *
 * The watermark's SVG file is drawn as an <image> that holds the file as a data URI. It used
 * to be copied into the QR's own SVG, so the file's ids, styles and other content became part
 * of whatever document showed the QR.
 */

const TEXT = 'https://uniqode.com';
const WATERMARK_URL = 'https://cdn.example.com/watermark.svg';
const WATERMARK_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><style>rect{stroke:#00ff00}</style>' +
    '<rect id="wm-rect" width="10" height="10" fill="#ff0000"/></svg>';

/** A server-style ImageIO that reads every image as the watermark file. */
class WatermarkImageIO implements ImageIO {
    async fetchImage(): Promise<Buffer> { return Buffer.from(WATERMARK_SVG); }
    async probeSize(): Promise<{ width: number; height: number }> { return { width: 10, height: 10 }; }
    async transcode(input: Buffer | ArrayBuffer, _opts: TranscodeOptions): Promise<Buffer | ArrayBuffer> { return input; }
    async detectFormat(): Promise<string> { return 'svg'; }
    async toBase64DataUri(): Promise<string> { return `data:image/svg+xml;base64,${Buffer.from(WATERMARK_SVG).toString('base64')}`; }
    async resizeToBase64(): Promise<string> { return `data:image/svg+xml;base64,${Buffer.from(WATERMARK_SVG).toString('base64')}`; }
}

async function buildWithWatermark(): Promise<string> {
    const qr = await new QRCodeBuilder({
        text: TEXT,
        watermark: { showWatermark: true, watermark: WATERMARK_URL, opacity: 0.5, width: 100, height: 40 },
        imageIO: new WatermarkImageIO(),
    }).build(CanvasType.SVG);
    return qr.svg as string;
}

describe('watermark', () => {
    it('is drawn as an image that holds the watermark file', async () => {
        const svg = await buildWithWatermark();
        const image = (svg.match(/<image\b[^>]*>/g) || []).find((tag) => tag.includes('data:image/svg+xml;base64,'));
        expect(image, 'watermark <image>').to.be.a('string');
        const data = (image!.match(/base64,([^"]+)"/) || [])[1];
        expect(Buffer.from(data, 'base64').toString('utf8')).to.equal(WATERMARK_SVG);
    });

    it('copies nothing from the file into the QR SVG', async () => {
        const svg = await buildWithWatermark();
        expect(svg).to.not.contain('<style>');
        expect(svg).to.not.contain('wm-rect');
        expect(svg).to.not.contain('#00ff00');
    });

    it('keeps the watermark size and opacity', async () => {
        const svg = await buildWithWatermark();
        expect(svg).to.match(/<svg\b[^>]*opacity="0\.5"[^>]*><image\b[^>]*height="40"[^>]*width="100"/);
    });
});

describe('bytesToBase64', () => {
    it('matches Node for text and binary bytes', () => {
        const bytes = Buffer.from([0x00, 0xff, 0x10, 0x80, 0x7f, 0xc3, 0xa9]);
        expect(bytesToBase64(bytes)).to.equal(bytes.toString('base64'));
        expect(bytesToBase64(Buffer.from('café & <svg>'))).to.equal(Buffer.from('café & <svg>').toString('base64'));
    });

    it('accepts an ArrayBuffer', () => {
        const bytes = new TextEncoder().encode('<svg/>');
        expect(bytesToBase64(bytes.slice().buffer)).to.equal(Buffer.from('<svg/>').toString('base64'));
    });

    it('encodes a large file without overflowing the call stack', () => {
        const bytes = Buffer.alloc(300 * 1024, 0x41);
        expect(bytesToBase64(bytes)).to.equal(bytes.toString('base64'));
    });

    it('works where Buffer does not exist, as in a browser', () => {
        const g = globalThis as any;
        const saved = g.Buffer;
        const bytes = new TextEncoder().encode('<svg/>');
        let result: string;
        delete g.Buffer;
        try {
            result = bytesToBase64(bytes.slice().buffer);
        } finally {
            g.Buffer = saved;
        }
        expect(result).to.equal(Buffer.from('<svg/>').toString('base64'));
    });
});
