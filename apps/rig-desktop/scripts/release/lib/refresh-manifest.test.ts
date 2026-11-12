import { createHash, randomBytes } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseUpdateManifest } from './manifest.ts';
import { digestFile, refreshMacManifestsAfterStaple } from './refresh-manifest.ts';

const sha512 = (bytes: Buffer) => createHash('sha512').update(bytes).digest('base64');

describe('refreshMacManifestsAfterStaple', () => {
  let dir: string;
  let dmg: string;
  let zip: string;
  let manifestText: string;
  const STALE_BLOCKMAP = Buffer.from('stale blockmap for the pre-staple dmg');

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'refresh-manifest-test-'));
    dmg = join(dir, 'rig-0.4.18-arm64.dmg');
    zip = join(dir, 'rig-0.4.18-arm64.zip');
    const dmgBytes = randomBytes(96 * 1024);
    const zipBytes = randomBytes(64 * 1024);
    writeFileSync(dmg, dmgBytes);
    writeFileSync(zip, zipBytes);
    writeFileSync(`${dmg}.blockmap`, STALE_BLOCKMAP);
    // What electron-builder writes before notarize-mac.ts runs.
    manifestText = `version: 0.4.18
files:
  - url: rig-0.4.18-arm64.zip
    sha512: ${sha512(zipBytes)}
    size: ${zipBytes.length}
  - url: rig-0.4.18-arm64.dmg
    sha512: ${sha512(dmgBytes)}
    size: ${dmgBytes.length}
path: rig-0.4.18-arm64.zip
sha512: ${sha512(zipBytes)}
releaseDate: '2026-11-12T02:41:04.644Z'
`;
    writeFileSync(join(dir, 'v1-stable-mac.yml'), manifestText);
    writeFileSync(join(dir, 'builder-debug.yml'), 'x64: []\n');
    // Stapling appends the notarization ticket to the DMG.
    appendFileSync(dmg, randomBytes(2458));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('rewrites the DMG sha512/size to the stapled bytes and leaves the zip entry alone', async () => {
    const stapled = readFileSync(dmg);
    const result = await refreshMacManifestsAfterStaple([dmg], dir);

    expect(result.manifests).toEqual([
      { path: join(dir, 'v1-stable-mac.yml'), updated: ['rig-0.4.18-arm64.dmg'] },
    ]);
    expect(result.unlisted).toEqual([]);
    const after = parseUpdateManifest(readFileSync(join(dir, 'v1-stable-mac.yml'), 'utf-8'));
    const before = parseUpdateManifest(manifestText);
    expect(after.files[1]).toEqual({
      url: 'rig-0.4.18-arm64.dmg',
      sha512: sha512(stapled),
      size: stapled.length,
    });
    expect(after.files[0]).toEqual(before.files[0]);
    expect({ path: after.path, sha512: after.sha512, releaseDate: after.releaseDate }).toEqual({
      path: before.path,
      sha512: before.sha512,
      releaseDate: before.releaseDate,
    });
    expect(readFileSync(join(dir, 'builder-debug.yml'), 'utf-8')).toBe('x64: []\n');
  });

  it("regenerates the .dmg.blockmap with electron-builder's own builder", async () => {
    const result = await refreshMacManifestsAfterStaple([dmg], dir);

    expect(result.blockmaps).toEqual([{ path: `${dmg}.blockmap`, action: 'regenerated' }]);
    const blockmap = JSON.parse(gunzipSync(readFileSync(`${dmg}.blockmap`)).toString()) as {
      files: { sizes: number[] }[];
    };
    const covered = blockmap.files[0]!.sizes.reduce((sum, n) => sum + n, 0);
    expect(covered).toBe(readFileSync(dmg).length);
  });

  it('deletes the stale .dmg.blockmap when the blockmap builder cannot be loaded', async () => {
    const result = await refreshMacManifestsAfterStaple([dmg], dir, {
      loadBlockMap: () => Promise.reject(new Error('moved')),
    });

    expect(result.blockmaps).toEqual([{ path: `${dmg}.blockmap`, action: 'deleted' }]);
    expect(existsSync(`${dmg}.blockmap`)).toBe(false);
    // The manifest is still refreshed.
    expect(result.manifests).toHaveLength(1);
  });

  it('reports a DMG no mac manifest lists, without touching anything', async () => {
    rmSync(join(dir, 'v1-stable-mac.yml'));
    rmSync(`${dmg}.blockmap`);
    const result = await refreshMacManifestsAfterStaple([dmg], dir);
    expect(result).toEqual({ manifests: [], unlisted: ['rig-0.4.18-arm64.dmg'], blockmaps: [] });
  });
});

describe('digestFile', () => {
  it('matches a one-shot sha512 (base64) and the byte length', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'digest-file-test-'));
    try {
      const bytes = randomBytes(3 * 1024 * 1024 + 17);
      const path = join(dir, 'f.bin');
      writeFileSync(path, bytes);
      expect(await digestFile(path)).toEqual({ sha512: sha512(bytes), size: bytes.length });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
