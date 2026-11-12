/**
 * Brings the mac update manifest(s) back in line with DMGs whose bytes
 * changed after electron-builder wrote them — i.e. after `notarize-mac.ts`
 * staples the notarization ticket onto each DMG.
 *
 * electron-builder writes `<channel>-mac.yml` (sha512 + size per file) and a
 * `<dmg>.blockmap` at build time. Stapling then appends to the DMG, so both
 * go stale: on 0.4.18 the DMG went 231124601 → 231127059 bytes and
 * verify-manifest failed until the manifest was patched by hand. The zip is
 * unaffected (electron-builder staples the .app before zipping it).
 *
 * The `.dmg.blockmap` is never read by the mac updater — electron-updater's
 * MacUpdater downloads only the zip (`findFile(files, "zip", ["pkg", "dmg"])`)
 * and diffs against the zip's blockmap — but it's uploaded next to the DMG,
 * so it's regenerated here with electron-builder's own `buildBlockMap` rather
 * than shipped describing different bytes. If that internal module can't be
 * loaded (electron-builder moved it), the stale blockmap is deleted instead:
 * safe, since nothing on mac consumes it.
 */

import { createHash } from 'node:crypto';
import {
  createReadStream,
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseUpdateManifest, rewriteManifestFileDigests, type FileDigest } from './manifest.ts';

export type BuildBlockMap = (
  inFile: string,
  compressionFormat: 'gzip',
  outFile: string
) => Promise<{ sha512: string; size: number }>;

export type RefreshResult = {
  /** Manifest path → the DMG urls rewritten in it. */
  manifests: { path: string; updated: string[] }[];
  /** DMG basenames no mac manifest in the release dir lists. */
  unlisted: string[];
  blockmaps: { path: string; action: 'regenerated' | 'deleted' }[];
};

/** SHA-512 (base64, electron-builder's encoding) and byte size, streamed. */
export async function digestFile(path: string): Promise<FileDigest> {
  const hash = createHash('sha512');
  let size = 0;
  for await (const chunk of createReadStream(path, { highWaterMark: 1024 * 1024 })) {
    hash.update(chunk as Buffer);
    size += (chunk as Buffer).length;
  }
  return { sha512: hash.digest('base64'), size };
}

/**
 * electron-builder 26's blockmap builder (pure JS, the same call it makes
 * for every dmg/zip). Resolved through electron-builder itself so it is the
 * exact app-builder-lib copy that built the release. Internal path — hence
 * the deletion fallback in `refreshMacManifestsAfterStaple`.
 */
export async function loadElectronBuilderBlockMap(): Promise<BuildBlockMap> {
  const fromHere = createRequire(import.meta.url);
  const fromElectronBuilder = createRequire(fromHere.resolve('electron-builder'));
  const modulePath = fromElectronBuilder.resolve(
    'app-builder-lib/out/targets/blockmap/blockmap.js'
  );
  const mod = (await import(pathToFileURL(modulePath).href)) as { buildBlockMap?: unknown };
  if (typeof mod.buildBlockMap !== 'function') {
    throw new Error(`${modulePath} no longer exports buildBlockMap`);
  }
  return mod.buildBlockMap as BuildBlockMap;
}

export async function refreshMacManifestsAfterStaple(
  dmgPaths: string[],
  releaseDir: string,
  options: { loadBlockMap?: () => Promise<BuildBlockMap> } = {}
): Promise<RefreshResult> {
  const digests = new Map<string, FileDigest>();
  for (const dmg of dmgPaths) digests.set(basename(dmg), await digestFile(dmg));

  const manifests: RefreshResult['manifests'] = [];
  const listed = new Set<string>();
  const manifestPaths = readdirSync(releaseDir)
    .filter((name) => name.endsWith('-mac.yml'))
    .map((name) => join(releaseDir, name));
  for (const path of manifestPaths) {
    const before = readFileSync(path, 'utf-8');
    const { text, updated } = rewriteManifestFileDigests(before, digests);
    if (updated.length === 0) continue;
    // Re-parse what's about to be written: the rewrite must land exactly.
    const reparsed = parseUpdateManifest(text);
    for (const url of updated) {
      const entry = reparsed.files.find((f) => f.url === url);
      const want = digests.get(url)!;
      if (!entry || entry.sha512 !== want.sha512 || entry.size !== want.size) {
        throw new Error(
          `${basename(path)}: rewritten ${url} entry does not read back as the stapled DMG`
        );
      }
      listed.add(url);
    }
    writeFileSync(path, text);
    manifests.push({ path, updated });
  }

  const blockmaps: RefreshResult['blockmaps'] = [];
  let buildBlockMap: BuildBlockMap | null | undefined;
  for (const dmg of dmgPaths) {
    const blockmapPath = `${dmg}.blockmap`;
    if (!existsSync(blockmapPath)) continue;
    if (buildBlockMap === undefined) {
      try {
        buildBlockMap = await (options.loadBlockMap ?? loadElectronBuilderBlockMap)();
      } catch {
        buildBlockMap = null;
      }
    }
    if (buildBlockMap === null) {
      rmSync(blockmapPath);
      blockmaps.push({ path: blockmapPath, action: 'deleted' });
      continue;
    }
    const info = await buildBlockMap(dmg, 'gzip', blockmapPath);
    const want = digests.get(basename(dmg))!;
    if (info.sha512 !== want.sha512 || info.size !== want.size) {
      throw new Error(`${basename(dmg)} changed while its blockmap was being rebuilt`);
    }
    blockmaps.push({ path: blockmapPath, action: 'regenerated' });
  }

  const unlisted = [...digests.keys()].filter((name) => !listed.has(name));
  return { manifests, unlisted, blockmaps };
}
