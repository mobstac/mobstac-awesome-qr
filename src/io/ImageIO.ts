/**
 * ImageIO — environment-agnostic interface for image I/O operations.
 *
 * Node implementation uses sharp + fetch.
 * Browser implementation uses image-server proxy + canvas/FileReader.
 */
export interface ImageIO {
    /**
     * When true, a logo or background image that can't be fetched or decoded is left out
     * and the QR is still drawn. BrowserImageIO sets it: in the dashboard the image comes
     * through an image proxy that answers with an error body when it can't fetch the image.
     * NodeImageIO and FileSystemImageIO leave it unset, so a server build still fails.
     */
    readonly skipUnreadableImages?: boolean;

    /** Fetch raw image bytes from a URL. */
    fetchImage(url: string): Promise<Buffer | ArrayBuffer>;

    /** Probe image dimensions without fully decoding. */
    probeSize(input: Buffer | ArrayBuffer | string): Promise<{ width: number; height: number }>;

    /** Resize/transcode image to the given format (e.g. 'png'). */
    transcode(input: Buffer | ArrayBuffer, opts: TranscodeOptions): Promise<Buffer | ArrayBuffer>;

    /** Detect the image format (e.g. 'png', 'jpeg', 'svg+xml'). */
    detectFormat(input: Buffer | ArrayBuffer): Promise<string>;

    /** Check if a URL points to an SVG resource. */
    isSvgUrl?(url: string): Promise<boolean>;

    /** Fetch image and return as base64 data URI. */
    toBase64DataUri(url: string): Promise<string>;

    /** Resize image and return as base64 data URI. */
    resizeToBase64(input: Buffer | ArrayBuffer, width: number, height: number): Promise<string>;
}

export interface TranscodeOptions {
    format: string;
    width?: number;
    height?: number;
    fit?: string;
}
