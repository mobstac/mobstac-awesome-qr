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

    const rejects = async (fn: () => Promise<unknown>) => {
        let err: Error | undefined;
        try { await fn(); } catch (e) { err = e as Error; }
        expect(err).to.be.instanceOf(Error);
        expect(err!.message).to.contain('escapes base directory');
    };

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
        await rejects(() => io.fetchImage('../outside.txt'));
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

    it('never reads through a dangling symlink, even once its outside target appears', async function () {
        const missing = path.join(root, 'appears-later.txt');
        const link = path.join(baseDir, 'dangling.txt');
        try { fs.symlinkSync(missing, link); } catch (e) { this.skip(); }
        // Target missing: ENOENT, never a fallback read of the link.
        let err: NodeJS.ErrnoException | undefined;
        try { await io.fetchImage('dangling.txt'); } catch (e) { err = e as NodeJS.ErrnoException; }
        expect(err).to.be.instanceOf(Error);
        expect(err!.code).to.equal('ENOENT');
        // The outside target now appears. Reproduce the race the old existsSync check left
        // open (target missing at the check, present at the read) by making existsSync
        // report "missing": the read must still be refused.
        fs.writeFileSync(missing, 'outside-later');
        // The real module, not the read-only `import * as` namespace.
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const fsMutable: { existsSync: (p: fs.PathLike) => boolean } = require('fs');
        const realExists = fsMutable.existsSync;
        fsMutable.existsSync = () => false;
        try {
            await rejects(() => io.fetchImage('dangling.txt'));
        } finally {
            fsMutable.existsSync = realExists;
        }
    });

    it('works when baseDir is itself a symlink (as /tmp is on macOS)', async function () {
        const realBase = path.join(root, 'real-base');
        const linkBase = path.join(root, 'link-base');
        fs.mkdirSync(realBase);
        fs.writeFileSync(path.join(realBase, 'in.txt'), 'via-link');
        try {
            fs.symlinkSync(realBase, linkBase);
            fs.symlinkSync(outsideFile, path.join(realBase, 'out-link.txt'));
        } catch (e) {
            this.skip();
        }
        const linked = new FileSystemImageIO(linkBase);
        expect((await linked.fetchImage('in.txt')).toString()).to.equal('via-link');
        await rejects(() => linked.fetchImage('out-link.txt'));
        await rejects(() => linked.fetchImage('../outside.txt'));
    });

    it("an empty baseDir means the current directory, not 'anywhere'", async () => {
        // Before this fix path.join('', '/abs/x') read /abs/x from anywhere on disk.
        const cwdIO = new FileSystemImageIO('');
        let err: Error | undefined;
        let buf: Buffer | undefined;
        try { buf = await cwdIO.fetchImage(outsideFile); } catch (e) { err = e as Error; }
        expect(buf).to.equal(undefined);
        expect(err).to.be.instanceOf(Error);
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
