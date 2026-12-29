import { expect } from 'chai';
import 'mocha';
import { CanvasType, QRCodeFrame } from '../Enums';
import { QRCodeBuilder } from '../index';
import { ImageIO, TranscodeOptions } from '../io/ImageIO';

/**
 * Two layout defects in 5.0.0–5.0.3 (5.0.4).
 *
 * 1. The barcode was placed by the width of its starting box (the QR's width minus the margins)
 *    instead of the width JsBarcode drew it at. Every barcode started at the left margin, and a
 *    GS1-128 barcode wider than the QR ran off the right edge, so it no longer scanned.
 * 2. An SVG logo whose root tag sets fill (fill="none" in every Figma export) got a second fill
 *    attribute, which makes the document unparseable: PNG/JPEG conversion failed.
 */

const TEXT = 'https://uniqode.com';
const FNC1 = String.fromCharCode(202);

/** The settings the QR Lambda draws with at size 1024. */
const SERVER = { size: 1024, margin: 80, dotScale: 1 };

function rootWidth(svg: string): number {
    const root = (svg.match(/<svg\b[^>]*>/) || [''])[0];
    return parseFloat((root.match(/\swidth="([\d.]+)"/) || [])[1]);
}

/** The barcode's own <svg>: the nested one whose width JsBarcode wrote in px. */
function barcodeBox(svg: string): { x: number; width: number } {
    const tag = (svg.match(/<svg\b[^>]*\swidth="[\d.]+px"[^>]*>/) || [])[0];
    expect(tag, 'barcode <svg>').to.be.a('string');
    return {
        x: parseFloat((tag!.match(/\sx="(-?[\d.]+)"/) || [])[1]),
        width: parseFloat((tag!.match(/\swidth="([\d.]+)px"/) || [])[1]),
    };
}

async function buildBarcode(barcodeType: string, barcodeValue: string, barcodeText: string, frameStyle?: QRCodeFrame) {
    const qr = await new QRCodeBuilder({
        ...SERVER, text: TEXT, frameStyle, frameText: 'SCAN ME',
        showBarcode: true, barcodeType, barcodeValue, barcodeText,
    }).build(CanvasType.SVG);
    return qr.svg as string;
}

/** Each tag's attribute names, to catch one set twice (an XML well-formedness error). */
function duplicateAttributes(svg: string): string[] {
    const found: string[] = [];
    for (const tag of svg.match(/<[a-zA-Z][^>]*>/g) || []) {
        const names = (tag.match(/\s([a-zA-Z_:][\w:.-]*)\s*=/g) || []).map((m) => m.trim().replace(/\s*=$/, ''));
        const dup = names.find((n, i) => names.indexOf(n) !== i);
        if (dup) found.push(`${dup} in ${tag.slice(0, 80)}`);
    }
    return found;
}

describe('barcode position (5.0.4)', () => {
    const cases: Array<[string, string, string, string, QRCodeFrame?]> = [
        ['GS1-128, 20 digits', 'CODE128', FNC1 + '40063813339310000123', '(8004) 40063813339310000123'],
        ['GS1-128, 11 letters', 'CODE128', FNC1 + 'ABCDEFGHIJK', '(8004) ABCDEFGHIJK'],
        ['GS1-128, 18-digit SSCC', 'CODE128', FNC1 + '340123450000000000', '(00) 340123450000000000'],
        ['GS1-128, 22 digits, bottom banner', 'CODE128', FNC1 + '4006381333931000012345', '(8004) 4006381333931000012345', QRCodeFrame.BANNER_BOTTOM],
        ['EAN-13', 'EAN13', '4006381333931', '04006381333931'],
        ['UPC-A', 'UPC', '012345678905', '00012345678905'],
        ['ITF-14', 'ITF14', '14006381333938', '14006381333938'],
    ];

    for (const [name, type, value, text, frame] of cases) {
        it(`${name}: stays inside the image and is centred`, async () => {
            const svg = await buildBarcode(type, value, text, frame);
            const width = rootWidth(svg);
            const { x, width: w } = barcodeBox(svg);
            const left = x;
            const right = width - (x + w);
            expect(left, 'left gap').to.be.at.least(0);
            expect(right, 'right gap').to.be.at.least(0);
            expect(Math.abs(left - right), `left ${left} vs right ${right}`).to.be.at.most(1);
        });
    }

    it('keeps a 10px quiet zone around the bars, as 4.x did', async () => {
        const svg = await buildBarcode('CODE128', FNC1 + '340123450000000000', '(00) 340123450000000000');
        // JsBarcode draws the bars after its margin: their group is moved 10px in.
        expect(svg).to.match(/<svg\b[^>]*\swidth="[\d.]+px"[^>]*><rect\b[^>]*><g\b[^>]*transform="translate\(10, 10\)"/);
    });
});

/** A server-style ImageIO that serves one SVG file as the logo. */
class SvgLogoImageIO implements ImageIO {
    private readonly file: string;
    constructor(file: string) { this.file = file; }
    async isSvgUrl(): Promise<boolean> { return true; }
    async fetchImage(): Promise<Buffer> { return Buffer.from(this.file); }
    async probeSize(): Promise<{ width: number; height: number }> { return { width: 24, height: 24 }; }
    async transcode(input: Buffer | ArrayBuffer, _opts: TranscodeOptions): Promise<Buffer | ArrayBuffer> { return input; }
    async detectFormat(): Promise<string> { return 'svg'; }
    async toBase64DataUri(): Promise<string> { return `data:image/svg+xml;base64,${Buffer.from(this.file).toString('base64')}`; }
    async resizeToBase64(): Promise<string> { return `data:image/svg+xml;base64,${Buffer.from(this.file).toString('base64')}`; }
}

async function buildWithLogo(file: string): Promise<string> {
    const qr = await new QRCodeBuilder({
        ...SERVER, size: 512, margin: 40, text: TEXT, logoImage: 'https://cdn.example.com/logo.svg',
        imageIO: new SvgLogoImageIO(file),
    }).build(CanvasType.SVG);
    return qr.svg as string;
}

/** The logo's root tag in the QR: the nested <svg> with the logo's 24x24 viewBox. */
function logoRoot(svg: string): string {
    const tag = (svg.match(/<svg\b[^>]*viewBox="0 0 24 24"[^>]*>/) || [])[0];
    expect(tag, 'logo <svg>').to.be.a('string');
    return tag!;
}

const fillsOf = (tag: string) => tag.match(/\sfill\s*=\s*("[^"]*"|'[^']*')/g) || [];

describe('SVG logo root fill (5.0.4)', () => {
    it('keeps a logo\'s fill="none" and adds no second fill (Figma export, outline shape)', async () => {
        const svg = await buildWithLogo(
            '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">' +
            '<circle cx="12" cy="12" r="9" stroke="#1D2BD8" stroke-width="2"/></svg>');
        expect(fillsOf(logoRoot(svg))).to.deep.equal([' fill="none"']);
        expect(duplicateAttributes(svg)).to.deep.equal([]);
    });

    it('keeps a logo\'s own root fill colour', async () => {
        const svg = await buildWithLogo(
            '<svg width="24" height="24" viewBox="0 0 24 24" fill="#E8251A" xmlns="http://www.w3.org/2000/svg">' +
            '<path d="M12 2a10 10 0 1 0 0 20a10 10 0 0 0 0-20z"/></svg>');
        expect(fillsOf(logoRoot(svg))).to.deep.equal([' fill="#E8251A"']);
        expect(duplicateAttributes(svg)).to.deep.equal([]);
    });

    it('still gives a logo without a root fill the black default', async () => {
        const svg = await buildWithLogo(
            '<svg width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">' +
            '<path d="M12 2a10 10 0 1 0 0 20a10 10 0 0 0 0-20z" fill="#1D2BD8"/></svg>');
        expect(fillsOf(logoRoot(svg))).to.have.length(1);
        expect(fillsOf(logoRoot(svg))[0]).to.match(/#000/);
        expect(duplicateAttributes(svg)).to.deep.equal([]);
    });

    it('does not mistake another attribute ending in "fill" for a root fill', async () => {
        const svg = await buildWithLogo(
            '<svg width="24" height="24" viewBox="0 0 24 24" data-fill="x" xmlns="http://www.w3.org/2000/svg">' +
            '<path d="M12 2a10 10 0 1 0 0 20a10 10 0 0 0 0-20z"/></svg>');
        const fills = fillsOf(logoRoot(svg));
        expect(fills).to.have.length(1);
        expect(fills[0]).to.match(/#000/);
    });
});
