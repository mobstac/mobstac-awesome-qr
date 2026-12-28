import { expect } from 'chai';
import 'mocha';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { FileSystemImageIO } from '../io/FileSystemImageIO';

describe('FileSystemImageIO path containment', () => {
    let root: string;
    let baseDir: string;
    let outsideFile: string;
    let io: FileSystemImageIO;

    before(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'fsio-'));
        baseDir = path.join(root, 'base');
        fs.mkdirSync(baseDir);
        fs.writeFileSync(path.join(baseDir, 'inside.txt'), 'inside');
        outsideFile = path.join(root, 'outside.txt');
        fs.writeFileSync(outsideFile, 'outside');
        io = new FileSystemImageIO(baseDir);
    });

    after(() => {
        fs.rmSync(root, { recursive: true, force: true });
    });

    it('reads a normal relative file inside base', async () => {
        const buf = await io.fetchImage('inside.txt');
        expect(buf.toString()).to.equal('inside');
    });

    it('rejects ../ escape', async () => {
        let err: Error | undefined;
        try {
            await io.fetchImage('../outside.txt');
        } catch (e) {
            err = e as Error;
        }
        expect(err).to.be.instanceOf(Error);
        expect(err!.message).to.contain('escapes base directory');
    });

    it('reads a leading-slash path from inside base', async () => {
        fs.mkdirSync(path.join(baseDir, 'logos'), { recursive: true });
        fs.writeFileSync(path.join(baseDir, 'logos', 'a.svg'), '<svg width="2" height="3"></svg>');
        expect((await io.fetchImage('/logos/a.svg')).toString()).to.contain('<svg');
        expect(await io.probeSize('/logos/a.svg')).to.deep.equal({ width: 2, height: 3 });
    });

    it('never reads an absolute path outside base (it is looked up under base)', async () => {
        let err: NodeJS.ErrnoException | undefined;
        try {
            await io.fetchImage(outsideFile);
        } catch (e) {
            err = e as NodeJS.ErrnoException;
        }
        expect(err).to.be.instanceOf(Error);
        expect(err!.code).to.equal('ENOENT');
    });

    it('rejects a leading-slash path that climbs out of base', async () => {
        await rejects(() => io.fetchImage('/../outside.txt'));
    });

    it('still handles data: URIs', async () => {
        const buf = await io.fetchImage('data:text/plain;base64,' + Buffer.from('hello').toString('base64'));
        expect(buf.toString()).to.equal('hello');
    });

    const rejects = async (fn: () => Promise<unknown>) => {
        let err: Error | undefined;
        try { await fn(); } catch (e) { err = e as Error; }
        expect(err).to.be.instanceOf(Error);
        expect(err!.message).to.contain('escapes base directory');
    };

    it('rejects a sibling directory that shares the base name as a prefix', async () => {
        const evil = path.join(root, 'base-evil');
        fs.mkdirSync(evil);
        fs.writeFileSync(path.join(evil, 'f'), 'evil');
        await rejects(() => io.fetchImage('../base-evil/f'));
    });

    it('rejects a symlink inside base that points outside it', async function () {
        const link = path.join(baseDir, 'link.txt');
        const dirLink = path.join(baseDir, 'dirlink');
        try {
            fs.symlinkSync(outsideFile, link);
            fs.symlinkSync(root, dirLink);
        } catch (e) {
            this.skip(); // symlinks unavailable (e.g. Windows without privileges)
        }
        await rejects(() => io.fetchImage('link.txt'));
        await rejects(() => io.fetchImage('dirlink/outside.txt'));
    });

    it('allows a symlink that stays inside base', async function () {
        const target = path.join(baseDir, 'inside.txt');
        const link = path.join(baseDir, 'inner-link.txt');
        try { fs.symlinkSync(target, link); } catch (e) { this.skip(); }
        expect((await io.fetchImage('inner-link.txt')).toString()).to.equal('inside');
    });

    it('reads a file from a nested subdirectory', async () => {
        fs.mkdirSync(path.join(baseDir, 'a', 'b'), { recursive: true });
        fs.writeFileSync(path.join(baseDir, 'a', 'b', 'deep.txt'), 'deep');
        expect((await io.fetchImage('a/b/deep.txt')).toString()).to.equal('deep');
        expect((await io.fetchImage('/a/b/deep.txt')).toString()).to.equal('deep');
    });

    it('probeSize(string) goes through containment and reads svg dimensions', async () => {
        fs.writeFileSync(path.join(baseDir, 'ok.svg'), '<svg width="30" height="40"></svg>');
        expect(await io.probeSize('ok.svg')).to.deep.equal({ width: 30, height: 40 });
        await rejects(() => io.probeSize('../outside.txt'));
    });

    it('toBase64DataUri goes through containment', async () => {
        fs.writeFileSync(path.join(baseDir, 'ok2.svg'), '<svg width="1" height="1"></svg>');
        const uri = await io.toBase64DataUri('ok2.svg');
        expect(uri.startsWith('data:image/svg+xml;base64,')).to.equal(true);
        await rejects(() => io.toBase64DataUri('../outside.txt'));
    });
});
