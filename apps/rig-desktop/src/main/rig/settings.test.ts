import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_RIG_SETTINGS } from '@shared/rig/settings';
import { RigSettingsStore } from './settings';

let dir: string;
let settingsPath: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'rig-settings-'));
  settingsPath = join(dir, 'nested', 'settings.json');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('RigSettingsStore', () => {
  it('returns defaults before initialize() and when no file exists yet', () => {
    const store = new RigSettingsStore(settingsPath);
    expect(store.get()).toEqual(DEFAULT_RIG_SETTINGS);
    store.initialize();
    expect(store.get()).toEqual(DEFAULT_RIG_SETTINGS);
    expect(existsSync(settingsPath)).toBe(false);
  });

  it('persists a set() to disk and reflects it in get()', () => {
    const store = new RigSettingsStore(settingsPath);
    store.initialize();

    const next = store.set({ theme: 'dark', chatPanelWidth: 320 });

    expect(next.theme).toBe('dark');
    expect(next.chatPanelWidth).toBe(320);
    expect(store.get()).toEqual(next);

    const onDisk = JSON.parse(readFileSync(settingsPath, 'utf8'));
    expect(onDisk).toEqual(next);
  });

  it('creates the parent directory (settings.json need not pre-exist)', () => {
    const store = new RigSettingsStore(settingsPath);
    store.initialize();
    store.set({ theme: 'light' });
    expect(existsSync(settingsPath)).toBe(true);
  });

  it('leaves no temp files behind after a write', () => {
    const store = new RigSettingsStore(settingsPath);
    store.initialize();
    store.set({ theme: 'dark' });
    const entries = readdirSync(join(dir, 'nested'));
    expect(entries).toEqual(['settings.json']);
  });

  it('a second store instance reads back what the first one wrote', () => {
    const first = new RigSettingsStore(settingsPath);
    first.initialize();
    first.set({ chatPanelCollapsed: true });

    const second = new RigSettingsStore(settingsPath);
    second.initialize();
    expect(second.get().chatPanelCollapsed).toBe(true);
  });

  it('merges lastHarnessByRig at the key level rather than replacing the map', () => {
    const store = new RigSettingsStore(settingsPath);
    store.initialize();
    store.set({ lastHarnessByRig: { 'binding-1': 'claude' } });
    store.set({ lastHarnessByRig: { 'binding-2': 'codex' } });

    expect(store.get().lastHarnessByRig).toEqual({
      'binding-1': 'claude',
      'binding-2': 'codex',
    });
  });

  it('merges lastModelByHarness/lastEffortByHarness/lastModeByHarness at the key level — one harness writing its pick never clobbers another', () => {
    const store = new RigSettingsStore(settingsPath);
    store.initialize();
    store.set({ lastModelByHarness: { claude: 'sonnet' } });
    store.set({ lastModelByHarness: { codex: 'gpt-5' } });
    store.set({ lastEffortByHarness: { claude: 'high' } });
    store.set({ lastEffortByHarness: { codex: 'medium' } });
    store.set({ lastModeByHarness: { claude: 'acceptEdits' } });
    store.set({ lastModeByHarness: { codex: 'read-only' } });

    expect(store.get().lastModelByHarness).toEqual({ claude: 'sonnet', codex: 'gpt-5' });
    expect(store.get().lastEffortByHarness).toEqual({ claude: 'high', codex: 'medium' });
    expect(store.get().lastModeByHarness).toEqual({ claude: 'acceptEdits', codex: 'read-only' });
  });

  it('an existing settings.json that predates lastModelByHarness/lastEffortByHarness/lastModeByHarness degrades all three to empty maps, not a throw', () => {
    mkdirSync(join(dir, 'nested'), { recursive: true });
    writeFileSync(
      settingsPath,
      JSON.stringify({ version: 1, theme: null, chatPanelWidth: null, chatPanelCollapsed: false, lastHarnessByRig: {}, lastOpenTabsByRig: {} })
    );
    const store = new RigSettingsStore(settingsPath);
    expect(() => store.initialize()).not.toThrow();
    expect(store.get().lastModelByHarness).toEqual({});
    expect(store.get().lastEffortByHarness).toEqual({});
    expect(store.get().lastModeByHarness).toEqual({});
  });

  it('keeps "Room sees" per space: one space pick never clobbers another, and bad values are dropped on load', () => {
    const store = new RigSettingsStore(settingsPath);
    store.initialize();
    expect(store.get().spacesRoomSees).toEqual({});
    store.set({ spacesRoomSees: { bnd_a: 'answer' } });
    store.set({ spacesRoomSees: { bnd_b: 'everything' } });
    expect(store.get().spacesRoomSees).toEqual({ bnd_a: 'answer', bnd_b: 'everything' });

    writeFileSync(
      settingsPath,
      JSON.stringify({ ...store.get(), spacesRoomSees: { bnd_a: 'steps', bnd_b: 'nothing', bnd_c: 3 } })
    );
    const reloaded = new RigSettingsStore(settingsPath);
    reloaded.initialize();
    expect(reloaded.get().spacesRoomSees).toEqual({ bnd_a: 'steps' });
  });

  it('keeps a default "Room sees" for spaces never set: steps until picked, saved, and a bad value falls back to steps', () => {
    const store = new RigSettingsStore(settingsPath);
    store.initialize();
    expect(store.get().spacesRoomSeesDefault).toBe('steps');
    store.set({ spacesRoomSeesDefault: 'answer' });

    const reloaded = new RigSettingsStore(settingsPath);
    reloaded.initialize();
    expect(reloaded.get().spacesRoomSeesDefault).toBe('answer');

    writeFileSync(settingsPath, JSON.stringify({ ...reloaded.get(), spacesRoomSeesDefault: 'nothing' }));
    const bad = new RigSettingsStore(settingsPath);
    bad.initialize();
    expect(bad.get().spacesRoomSeesDefault).toBe('steps');
  });

  it('keeps the chat view: flow until picked, saved, and a bad value falls back to flow', () => {
    const store = new RigSettingsStore(settingsPath);
    store.initialize();
    expect(store.get().spacesChatView).toBe('flow');
    store.set({ spacesChatView: 'threads' });

    const reloaded = new RigSettingsStore(settingsPath);
    reloaded.initialize();
    expect(reloaded.get().spacesChatView).toBe('threads');

    writeFileSync(settingsPath, JSON.stringify({ ...reloaded.get(), spacesChatView: 'nested' }));
    const bad = new RigSettingsStore(settingsPath);
    bad.initialize();
    expect(bad.get().spacesChatView).toBe('flow');
  });

  it('merges lastOpenTabsByRig at the key level — one rig writing its tabs never clobbers another', () => {
    const store = new RigSettingsStore(settingsPath);
    store.initialize();
    store.set({ lastOpenTabsByRig: { 'binding-1': { sessionIds: ['s1', 's2'], activeId: 's1' } } });
    store.set({ lastOpenTabsByRig: { 'binding-2': { sessionIds: ['s3'], activeId: 's3' } } });

    expect(store.get().lastOpenTabsByRig).toEqual({
      'binding-1': { sessionIds: ['s1', 's2'], activeId: 's1' },
      'binding-2': { sessionIds: ['s3'], activeId: 's3' },
    });
  });

  it('overwrites a rig own entry wholesale on a repeat write for that rig', () => {
    const store = new RigSettingsStore(settingsPath);
    store.initialize();
    store.set({ lastOpenTabsByRig: { 'binding-1': { sessionIds: ['s1', 's2'], activeId: 's1' } } });
    store.set({ lastOpenTabsByRig: { 'binding-1': { sessionIds: ['s2'], activeId: 's2' } } });

    expect(store.get().lastOpenTabsByRig['binding-1']).toEqual({ sessionIds: ['s2'], activeId: 's2' });
  });

  it('degrades a corrupt lastOpenTabsByRig entry to an empty map rather than throwing', () => {
    mkdirSync(join(dir, 'nested'), { recursive: true });
    writeFileSync(
      settingsPath,
      JSON.stringify({
        ...DEFAULT_RIG_SETTINGS,
        lastOpenTabsByRig: { 'binding-1': { sessionIds: 'not-an-array' } },
      })
    );
    const store = new RigSettingsStore(settingsPath);
    expect(() => store.initialize()).not.toThrow();
    expect(store.get().lastOpenTabsByRig).toEqual({});
  });

  it('does not touch unrelated keys on a partial set()', () => {
    const store = new RigSettingsStore(settingsPath);
    store.initialize();
    store.set({ theme: 'dark', chatPanelWidth: 280 });
    store.set({ theme: 'light' });

    expect(store.get()).toMatchObject({ theme: 'light', chatPanelWidth: 280 });
  });

  describe('hasSeenOnboarding grandfathering (round H2)', () => {
    it('a brand-new install (no file at all) starts false — the one genuine first run', () => {
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      expect(store.get().hasSeenOnboarding).toBe(false);
    });

    it('an existing settings.json that predates this field defaults it to true, not false', () => {
      mkdirSync(join(dir, 'nested'), { recursive: true });
      writeFileSync(
        settingsPath,
        JSON.stringify({ version: 1, theme: 'dark', chatPanelWidth: null, chatPanelCollapsed: false, lastHarnessByRig: {}, lastOpenTabsByRig: {} })
      );
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      expect(store.get().hasSeenOnboarding).toBe(true);
    });

    it('an explicit false already on disk is honored, not upgraded to true', () => {
      mkdirSync(join(dir, 'nested'), { recursive: true });
      writeFileSync(settingsPath, JSON.stringify({ ...DEFAULT_RIG_SETTINGS, hasSeenOnboarding: false }));
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      expect(store.get().hasSeenOnboarding).toBe(false);
    });

    it('set({ hasSeenOnboarding: true }) persists and round-trips', () => {
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      store.set({ hasSeenOnboarding: true });

      const second = new RigSettingsStore(settingsPath);
      second.initialize();
      expect(second.get().hasSeenOnboarding).toBe(true);
    });
  });

  describe('newHomeEnabled: on for everyone since 0.4.21', () => {
    it('a brand-new install (no file at all) gets the new Home', () => {
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      expect(store.get().newHomeEnabled).toBe(true);
    });

    it('a settings.json from before 0.4.21 gets it once, saved off or without the field, then an opt-out sticks', () => {
      mkdirSync(join(dir, 'nested'), { recursive: true });
      writeFileSync(settingsPath, JSON.stringify({ version: 1, theme: 'dark' }));
      const without = new RigSettingsStore(settingsPath);
      without.initialize();
      expect(without.get().newHomeEnabled).toBe(true);

      const { newHomeDefaultOnApplied: _, ...older } = DEFAULT_RIG_SETTINGS;
      writeFileSync(settingsPath, JSON.stringify({ ...older, newHomeEnabled: false }));
      const first = new RigSettingsStore(settingsPath);
      first.initialize();
      expect(first.get().newHomeEnabled).toBe(true);
      first.set({ newHomeEnabled: false });
      const second = new RigSettingsStore(settingsPath);
      second.initialize();
      expect(second.get().newHomeEnabled).toBe(false);
    });

    it('a saved value is honored either way once applied', () => {
      mkdirSync(join(dir, 'nested'), { recursive: true });
      writeFileSync(settingsPath, JSON.stringify({ ...DEFAULT_RIG_SETTINGS, newHomeEnabled: false }));
      const off = new RigSettingsStore(settingsPath);
      off.initialize();
      expect(off.get().newHomeEnabled).toBe(false);
      writeFileSync(settingsPath, JSON.stringify({ ...DEFAULT_RIG_SETTINGS, newHomeEnabled: true }));
      const on = new RigSettingsStore(settingsPath);
      on.initialize();
      expect(on.get().newHomeEnabled).toBe(true);
    });
  });

  describe('alphaEnabled: off unless turned on', () => {
    it('a brand-new install and an existing file without it are both off', () => {
      const fresh = new RigSettingsStore(settingsPath);
      fresh.initialize();
      expect(fresh.get().alphaEnabled).toBe(false);
      mkdirSync(join(dir, 'nested'), { recursive: true });
      writeFileSync(settingsPath, JSON.stringify({ version: 1, theme: 'dark' }));
      const existing = new RigSettingsStore(settingsPath);
      existing.initialize();
      expect(existing.get().alphaEnabled).toBe(false);
    });

    it('a saved on stays on', () => {
      mkdirSync(join(dir, 'nested'), { recursive: true });
      writeFileSync(settingsPath, JSON.stringify({ ...DEFAULT_RIG_SETTINGS, alphaEnabled: true }));
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      expect(store.get().alphaEnabled).toBe(true);
    });
  });

  describe('firstRunSeen and firstRunProgress', () => {
    it('a brand-new install has seen no first run and has none under way', () => {
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      expect(store.get()).toMatchObject({ firstRunSeen: 0, firstRunProgress: null, debugMode: false });
    });

    it('an existing settings.json without the field gets the first run once, unlike hasSeenOnboarding', () => {
      mkdirSync(join(dir, 'nested'), { recursive: true });
      writeFileSync(settingsPath, JSON.stringify({ version: 1, theme: 'dark' }));
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      expect(store.get()).toMatchObject({ firstRunSeen: 0, hasSeenOnboarding: true });
    });

    it('progress round-trips, and a malformed one reads as none', () => {
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      store.set({ firstRunSeen: 1, firstRunProgress: { step: 'setup', readStarted: false } });
      const second = new RigSettingsStore(settingsPath);
      second.initialize();
      expect(second.get()).toMatchObject({
        firstRunSeen: 1,
        firstRunProgress: { step: 'setup', readStarted: false },
      });

      writeFileSync(
        settingsPath,
        JSON.stringify({ ...DEFAULT_RIG_SETTINGS, firstRunProgress: { step: 'nowhere' } })
      );
      const third = new RigSettingsStore(settingsPath);
      third.initialize();
      expect(third.get().firstRunProgress).toBeNull();
    });
  });

  describe('rigsRailView (round 2 — filter/sort persistence)', () => {
    it('defaults to all/recent before anything is ever set', () => {
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      expect(store.get().rigsRailView).toEqual({ filter: 'all', sort: 'recent' });
    });

    it('set() persists and round-trips through a second store instance', () => {
      const first = new RigSettingsStore(settingsPath);
      first.initialize();
      first.set({ rigsRailView: { filter: 'local', sort: 'name' } });

      const second = new RigSettingsStore(settingsPath);
      second.initialize();
      expect(second.get().rigsRailView).toEqual({ filter: 'local', sort: 'name' });
    });

    it('an existing settings.json that predates this field degrades to the default, not a throw', () => {
      mkdirSync(join(dir, 'nested'), { recursive: true });
      writeFileSync(
        settingsPath,
        JSON.stringify({ version: 1, theme: null, chatPanelWidth: null, chatPanelCollapsed: false, lastHarnessByRig: {}, lastOpenTabsByRig: {} })
      );
      const store = new RigSettingsStore(settingsPath);
      expect(() => store.initialize()).not.toThrow();
      expect(store.get().rigsRailView).toEqual({ filter: 'all', sort: 'recent' });
    });

    it('a malformed value (bad filter/sort strings) degrades to the default rather than passing through', () => {
      mkdirSync(join(dir, 'nested'), { recursive: true });
      writeFileSync(
        settingsPath,
        JSON.stringify({ ...DEFAULT_RIG_SETTINGS, rigsRailView: { filter: 'bogus', sort: 'name' } })
      );
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      expect(store.get().rigsRailView).toEqual({ filter: 'all', sort: 'recent' });
    });

    it('replaces wholesale on set() — not merged at a key level (it is not a per-rig map)', () => {
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      store.set({ rigsRailView: { filter: 'shared', sort: 'recent' } });
      store.set({ rigsRailView: { filter: 'all', sort: 'name' } });

      expect(store.get().rigsRailView).toEqual({ filter: 'all', sort: 'name' });
    });
  });

  describe('updateLastCheckedAt / updateAnnouncedVersion (round — make app updates visible)', () => {
    it('both default to null before anything is ever set', () => {
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      expect(store.get().updateLastCheckedAt).toBeNull();
      expect(store.get().updateAnnouncedVersion).toBeNull();
    });

    it('set() persists and round-trips through a second store instance', () => {
      const first = new RigSettingsStore(settingsPath);
      first.initialize();
      first.set({ updateLastCheckedAt: 1_700_000_000_000, updateAnnouncedVersion: '2.0.0' });

      const second = new RigSettingsStore(settingsPath);
      second.initialize();
      expect(second.get().updateLastCheckedAt).toBe(1_700_000_000_000);
      expect(second.get().updateAnnouncedVersion).toBe('2.0.0');
    });

    it('an existing settings.json that predates these fields degrades both to null, not a throw', () => {
      mkdirSync(join(dir, 'nested'), { recursive: true });
      writeFileSync(
        settingsPath,
        JSON.stringify({ version: 1, theme: null, chatPanelWidth: null, chatPanelCollapsed: false, lastHarnessByRig: {}, lastOpenTabsByRig: {} })
      );
      const store = new RigSettingsStore(settingsPath);
      expect(() => store.initialize()).not.toThrow();
      expect(store.get().updateLastCheckedAt).toBeNull();
      expect(store.get().updateAnnouncedVersion).toBeNull();
    });

    it('a malformed value (wrong type) degrades to null rather than passing through', () => {
      mkdirSync(join(dir, 'nested'), { recursive: true });
      writeFileSync(
        settingsPath,
        JSON.stringify({ ...DEFAULT_RIG_SETTINGS, updateLastCheckedAt: 'not-a-number', updateAnnouncedVersion: 42 })
      );
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      expect(store.get().updateLastCheckedAt).toBeNull();
      expect(store.get().updateAnnouncedVersion).toBeNull();
    });

    it('does not touch the other on a partial set() of just one', () => {
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      store.set({ updateAnnouncedVersion: '1.5.0' });
      expect(store.get().updateLastCheckedAt).toBeNull();
      expect(store.get().updateAnnouncedVersion).toBe('1.5.0');
    });
  });

  describe('hiddenByRig (Hide round)', () => {
    it('defaults to an empty map before anything is ever set', () => {
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      expect(store.get().hiddenByRig).toEqual({});
    });

    it('merges at the key level rather than replacing the map', () => {
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      store.set({ hiddenByRig: { 'binding-1': true } });
      store.set({ hiddenByRig: { 'binding-2': true } });

      expect(store.get().hiddenByRig).toEqual({ 'binding-1': true, 'binding-2': true });
    });

    it('unhide (false) overwrites a rig\'s own entry without touching another\'s', () => {
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      store.set({ hiddenByRig: { 'binding-1': true, 'binding-2': true } });
      store.set({ hiddenByRig: { 'binding-1': false } });

      expect(store.get().hiddenByRig).toEqual({ 'binding-1': false, 'binding-2': true });
    });

    it('persists and round-trips through a second store instance', () => {
      const first = new RigSettingsStore(settingsPath);
      first.initialize();
      first.set({ hiddenByRig: { 'binding-1': true } });

      const second = new RigSettingsStore(settingsPath);
      second.initialize();
      expect(second.get().hiddenByRig).toEqual({ 'binding-1': true });
    });

    it('an existing settings.json that predates this field degrades to an empty map, not a throw', () => {
      mkdirSync(join(dir, 'nested'), { recursive: true });
      writeFileSync(
        settingsPath,
        JSON.stringify({ version: 1, theme: null, chatPanelWidth: null, chatPanelCollapsed: false, lastHarnessByRig: {}, lastOpenTabsByRig: {} })
      );
      const store = new RigSettingsStore(settingsPath);
      expect(() => store.initialize()).not.toThrow();
      expect(store.get().hiddenByRig).toEqual({});
    });

    it('a malformed value (non-boolean entries) degrades to an empty map rather than passing through', () => {
      mkdirSync(join(dir, 'nested'), { recursive: true });
      writeFileSync(
        settingsPath,
        JSON.stringify({ ...DEFAULT_RIG_SETTINGS, hiddenByRig: { 'binding-1': 'yes' } })
      );
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      expect(store.get().hiddenByRig).toEqual({});
    });
  });

  describe('pinnedPathsByRig (card rail round)', () => {
    it('defaults to an empty map before anything is ever pinned', () => {
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      expect(store.get().pinnedPathsByRig).toEqual({});
    });

    it('merges at the key level rather than replacing the map', () => {
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      store.set({ pinnedPathsByRig: { 'binding-1': ['a.md'] } });
      store.set({ pinnedPathsByRig: { 'binding-2': ['b.md'] } });

      expect(store.get().pinnedPathsByRig).toEqual({
        'binding-1': ['a.md'],
        'binding-2': ['b.md'],
      });
    });

    it('a rig\'s own pin list is replaced wholesale by the next set() for that rig, without touching another\'s', () => {
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      store.set({ pinnedPathsByRig: { 'binding-1': ['a.md'], 'binding-2': ['z.md'] } });
      store.set({ pinnedPathsByRig: { 'binding-1': ['a.md', 'b.md'] } });

      expect(store.get().pinnedPathsByRig).toEqual({
        'binding-1': ['a.md', 'b.md'],
        'binding-2': ['z.md'],
      });
    });

    it('persists and round-trips through a second store instance', () => {
      const first = new RigSettingsStore(settingsPath);
      first.initialize();
      first.set({ pinnedPathsByRig: { 'binding-1': ['a.md'] } });

      const second = new RigSettingsStore(settingsPath);
      second.initialize();
      expect(second.get().pinnedPathsByRig).toEqual({ 'binding-1': ['a.md'] });
    });

    it('an existing settings.json that predates this field degrades to an empty map, not a throw', () => {
      mkdirSync(join(dir, 'nested'), { recursive: true });
      writeFileSync(
        settingsPath,
        JSON.stringify({ version: 1, theme: null, chatPanelWidth: null, chatPanelCollapsed: false, lastHarnessByRig: {}, lastOpenTabsByRig: {} })
      );
      const store = new RigSettingsStore(settingsPath);
      expect(() => store.initialize()).not.toThrow();
      expect(store.get().pinnedPathsByRig).toEqual({});
    });

    it('a malformed value (non-string-array entries) degrades to an empty map rather than passing through', () => {
      mkdirSync(join(dir, 'nested'), { recursive: true });
      writeFileSync(
        settingsPath,
        JSON.stringify({ ...DEFAULT_RIG_SETTINGS, pinnedPathsByRig: { 'binding-1': 'not-an-array' } })
      );
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      expect(store.get().pinnedPathsByRig).toEqual({});
    });
  });

  describe('fileTreeViewByRig (working-set sort + filters round; renamed sort/filter values in the navigator v2 round)', () => {
    it('defaults to an empty map before any rig has chosen a sort/filter', () => {
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      expect(store.get().fileTreeViewByRig).toEqual({});
    });

    it('merges at the key level rather than replacing the map', () => {
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      store.set({ fileTreeViewByRig: { 'binding-1': { sort: 'modified', filter: 'unseen' } } });
      store.set({ fileTreeViewByRig: { 'binding-2': { sort: 'name', filter: 'all' } } });

      expect(store.get().fileTreeViewByRig).toEqual({
        'binding-1': { sort: 'modified', filter: 'unseen' },
        'binding-2': { sort: 'name', filter: 'all' },
      });
    });

    it('a rig\'s own choice is replaced wholesale by the next set() for that rig, without touching another\'s', () => {
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      store.set({ fileTreeViewByRig: { 'binding-1': { sort: 'modified', filter: 'all' } } });
      store.set({ fileTreeViewByRig: { 'binding-1': { sort: 'smart', filter: 'unseen' } } });

      expect(store.get().fileTreeViewByRig['binding-1']).toEqual({ sort: 'smart', filter: 'unseen' });
    });

    it('persists and round-trips through a second store instance', () => {
      const first = new RigSettingsStore(settingsPath);
      first.initialize();
      first.set({ fileTreeViewByRig: { 'binding-1': { sort: 'smart', filter: 'unseen' } } });

      const second = new RigSettingsStore(settingsPath);
      second.initialize();
      expect(second.get().fileTreeViewByRig).toEqual({ 'binding-1': { sort: 'smart', filter: 'unseen' } });
    });

    it('an existing settings.json that predates this field degrades to an empty map, not a throw', () => {
      mkdirSync(join(dir, 'nested'), { recursive: true });
      writeFileSync(
        settingsPath,
        JSON.stringify({ version: 1, theme: null, chatPanelWidth: null, chatPanelCollapsed: false, lastHarnessByRig: {}, lastOpenTabsByRig: {} })
      );
      const store = new RigSettingsStore(settingsPath);
      expect(() => store.initialize()).not.toThrow();
      expect(store.get().fileTreeViewByRig).toEqual({});
    });

    it('a malformed entry (unknown sort/filter) degrades that entry alone, not a throw', () => {
      mkdirSync(join(dir, 'nested'), { recursive: true });
      writeFileSync(
        settingsPath,
        JSON.stringify({ ...DEFAULT_RIG_SETTINGS, fileTreeViewByRig: { 'binding-1': { sort: 'bogus', filter: 'all' } } })
      );
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      expect(store.get().fileTreeViewByRig).toEqual({});
    });

    it('a round-1 settings.json (old sort/filter names) drops only the stale entries, keeping every valid one', () => {
      mkdirSync(join(dir, 'nested'), { recursive: true });
      writeFileSync(
        settingsPath,
        JSON.stringify({
          ...DEFAULT_RIG_SETTINGS,
          fileTreeViewByRig: {
            'binding-old': { sort: 'workingSet', filter: 'agents' }, // round-1 names, no longer valid
            'binding-new': { sort: 'modified', filter: 'unseen' }, // already v2-shaped
          },
        })
      );
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      expect(store.get().fileTreeViewByRig).toEqual({ 'binding-new': { sort: 'modified', filter: 'unseen' } });
    });
  });

  describe('rigsRailView accepts the \'hidden\' filter (Hide round)', () => {
    it('round-trips filter: "hidden" through set()', () => {
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      store.set({ rigsRailView: { filter: 'hidden', sort: 'recent' } });
      expect(store.get().rigsRailView).toEqual({ filter: 'hidden', sort: 'recent' });
    });
  });

  describe('autoApproveAgentActions (global auto-approve setting)', () => {
    it('defaults to false before anything is ever set', () => {
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      expect(store.get().autoApproveAgentActions).toBe(false);
    });

    it('set() persists and round-trips through a second store instance', () => {
      const first = new RigSettingsStore(settingsPath);
      first.initialize();
      first.set({ autoApproveAgentActions: true });

      const second = new RigSettingsStore(settingsPath);
      second.initialize();
      expect(second.get().autoApproveAgentActions).toBe(true);
    });

    it('an existing settings.json that predates this field degrades to false, not a throw', () => {
      mkdirSync(join(dir, 'nested'), { recursive: true });
      writeFileSync(
        settingsPath,
        JSON.stringify({ version: 1, theme: null, chatPanelWidth: null, chatPanelCollapsed: false, lastHarnessByRig: {}, lastOpenTabsByRig: {} })
      );
      const store = new RigSettingsStore(settingsPath);
      expect(() => store.initialize()).not.toThrow();
      expect(store.get().autoApproveAgentActions).toBe(false);
    });

    it('a malformed value (wrong type) degrades to false rather than passing through', () => {
      mkdirSync(join(dir, 'nested'), { recursive: true });
      writeFileSync(
        settingsPath,
        JSON.stringify({ ...DEFAULT_RIG_SETTINGS, autoApproveAgentActions: 'yes' })
      );
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      expect(store.get().autoApproveAgentActions).toBe(false);
    });
  });

  describe('spacesRoomDiskCache (on by default since 0.4.9)', () => {
    it('is on by default, and for a file from before it existed', () => {
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      expect(store.get().spacesRoomDiskCache).toBe(true);
      mkdirSync(join(dir, 'nested'), { recursive: true });
      writeFileSync(settingsPath, JSON.stringify({ version: 1, theme: null }));
      const older = new RigSettingsStore(settingsPath);
      older.initialize();
      expect(older.get().spacesRoomDiskCache).toBe(true);
    });

    it('turned on, it stays on; anything but true reads as off', () => {
      const first = new RigSettingsStore(settingsPath);
      first.initialize();
      first.set({ spacesRoomDiskCache: true });
      const second = new RigSettingsStore(settingsPath);
      second.initialize();
      expect(second.get().spacesRoomDiskCache).toBe(true);
      writeFileSync(settingsPath, JSON.stringify({ ...DEFAULT_RIG_SETTINGS, spacesRoomDiskCache: 'yes' }));
      const third = new RigSettingsStore(settingsPath);
      third.initialize();
      expect(third.get().spacesRoomDiskCache).toBe(false);
    });
  });

  describe('roomThemesEnabled (on by default since 0.4.9)', () => {
    it('is on by default, and for a file from before it existed', () => {
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      expect(store.get().roomThemesEnabled).toBe(true);
      mkdirSync(join(dir, 'nested'), { recursive: true });
      writeFileSync(settingsPath, JSON.stringify({ version: 1, theme: null }));
      const older = new RigSettingsStore(settingsPath);
      older.initialize();
      expect(older.get().roomThemesEnabled).toBe(true);
    });

    it('turned on, it stays on; anything but true reads as off', () => {
      const first = new RigSettingsStore(settingsPath);
      first.initialize();
      first.set({ roomThemesEnabled: true });
      const second = new RigSettingsStore(settingsPath);
      second.initialize();
      expect(second.get().roomThemesEnabled).toBe(true);
      writeFileSync(
        settingsPath,
        JSON.stringify({ ...DEFAULT_RIG_SETTINGS, roomThemesEnabled: 'yes' })
      );
      const third = new RigSettingsStore(settingsPath);
      third.initialize();
      expect(third.get().roomThemesEnabled).toBe(false);
    });
  });

  describe('showPlainRigs', () => {
    it('is off until set, and keeps true once saved', () => {
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      expect(store.get().showPlainRigs).toBe(false);
      mkdirSync(join(dir, 'nested'), { recursive: true });
      writeFileSync(settingsPath, JSON.stringify({ ...DEFAULT_RIG_SETTINGS, showPlainRigs: true }));
      const reloaded = new RigSettingsStore(settingsPath);
      reloaded.initialize();
      expect(reloaded.get().showPlainRigs).toBe(true);
    });
  });

  describe('spacesEnabled (on for everyone since 0.4.3, no longer switchable)', () => {

    it('defaults to true before anything is ever set', () => {
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      expect(store.get().spacesEnabled).toBe(true);
    });

    it('a file that saved false loads as true, before and after the 0.4.3 switch', () => {
      mkdirSync(join(dir, 'nested'), { recursive: true });
      const { spacesDefaultOnApplied: _, ...older } = DEFAULT_RIG_SETTINGS;
      writeFileSync(settingsPath, JSON.stringify({ ...older, spacesEnabled: false }));
      const first = new RigSettingsStore(settingsPath);
      first.initialize();
      expect(first.get().spacesEnabled).toBe(true);

      writeFileSync(settingsPath, JSON.stringify({ ...DEFAULT_RIG_SETTINGS, spacesEnabled: false }));
      const second = new RigSettingsStore(settingsPath);
      second.initialize();
      expect(second.get().spacesEnabled).toBe(true);
    });

    it('0.4.9: a settings.json that saved the disk cache and Room themes off gets both on once, then an opt-out sticks', () => {
      mkdirSync(join(dir, 'nested'), { recursive: true });
      const { cacheAndThemesDefaultOnApplied: _, ...older } = DEFAULT_RIG_SETTINGS;
      writeFileSync(
        settingsPath,
        JSON.stringify({ ...older, spacesRoomDiskCache: false, roomThemesEnabled: false })
      );
      const first = new RigSettingsStore(settingsPath);
      first.initialize();
      expect(first.get().spacesRoomDiskCache).toBe(true);
      expect(first.get().roomThemesEnabled).toBe(true);
      first.set({ roomThemesEnabled: false });

      const second = new RigSettingsStore(settingsPath);
      second.initialize();
      expect(second.get().roomThemesEnabled).toBe(false);
      expect(second.get().spacesRoomDiskCache).toBe(true);
    });

    it('an existing settings.json that predates this field loads as true, not a throw', () => {
      mkdirSync(join(dir, 'nested'), { recursive: true });
      writeFileSync(
        settingsPath,
        JSON.stringify({ version: 1, theme: null, chatPanelWidth: null, chatPanelCollapsed: false, lastHarnessByRig: {}, lastOpenTabsByRig: {} })
      );
      const store = new RigSettingsStore(settingsPath);
      expect(() => store.initialize()).not.toThrow();
      expect(store.get().spacesEnabled).toBe(true);
    });

    it('a malformed value (wrong type) still loads as true', () => {
      mkdirSync(join(dir, 'nested'), { recursive: true });
      writeFileSync(
        settingsPath,
        JSON.stringify({ ...DEFAULT_RIG_SETTINGS, spacesEnabled: 'yes' })
      );
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      expect(store.get().spacesEnabled).toBe(true);
    });
  });

  it('degrades a corrupt settings.json to defaults instead of throwing', () => {
    mkdirSync(join(dir, 'nested'), { recursive: true });
    writeFileSync(settingsPath, 'not json');

    const store = new RigSettingsStore(settingsPath);
    expect(() => store.initialize()).not.toThrow();
    expect(store.get()).toEqual(DEFAULT_RIG_SETTINGS);
  });

  it('notifies subscribers on set(), and stops after unsubscribe', () => {
    const store = new RigSettingsStore(settingsPath);
    store.initialize();

    const seen: boolean[] = [];
    const unsubscribe = store.subscribe((settings) => {
      seen.push(settings.chatPanelCollapsed);
    });

    store.set({ chatPanelCollapsed: true });
    unsubscribe();
    store.set({ chatPanelCollapsed: false });

    expect(seen).toEqual([true]);
  });

  describe('importLegacy', () => {
    it('applies legacy values when no settings file exists yet', () => {
      const store = new RigSettingsStore(settingsPath);
      store.initialize();

      const next = store.importLegacy({ theme: 'dark', chatPanelWidth: 300 });

      expect(next.theme).toBe('dark');
      expect(next.chatPanelWidth).toBe(300);
      expect(existsSync(settingsPath)).toBe(true);
    });

    it('is a no-op once a settings file already exists (idempotent across boots)', () => {
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      store.set({ theme: 'light' });

      const next = store.importLegacy({ theme: 'dark' });

      expect(next.theme).toBe('light');
    });

    it('does not write a file when there is nothing to import', () => {
      const store = new RigSettingsStore(settingsPath);
      store.initialize();
      store.importLegacy({});
      expect(existsSync(settingsPath)).toBe(false);
    });
  });
});
