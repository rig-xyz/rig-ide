import { defineEvent } from '../lib/ipc/events';
import { DEFAULT_PAGE_SIGN_INS, type PageSignInsState } from '../pages/sign-in-sites';
import { DEFAULT_ROOM_SEES, type RoomSees } from '../spaces/room-sees';
import type { FirstRunProgress } from './first-run';
import { DEFAULT_NOTIFICATION_PREFS, type NotificationPrefs } from './notifications';

/**
 * Main-owned app preferences (`persistence-design.md`'s "Preferences" layer)
 * — a single schema-versioned `userData/settings.json`, deliberately
 * separate from Emdash's inherited `app_settings` SQLite table (design doc
 * principle 3: our own state, not woven into theirs). Renderer `localStorage`
 * is not durable enough to be the source of truth (cache-clearable,
 * partition-bound, invisible to main) — see `main/rig/settings.ts` for the
 * store and `renderer/lib/settings.ts` for the localStorage-mirror/migration
 * side of this.
 */

export const RIG_SETTINGS_VERSION = 1;

/** Which chat tabs were open for one rig, and which was active — Round D's tab restore. */
export type RigOpenTabsState = {
  /** Ordered session ids (rig_sessions.id) — restored as read-only replay views, never live. */
  sessionIds: string[];
  activeId: string | null;
};

/**
 * Round: rigs-rail filter/sort (Dylan — "I like the three dots," calmer at
 * 15+ rigs). `'shared'` mirrors `deriveRelayOnlyRowStatus`'s own role-based
 * "shared with you" test (role !== owner) — not "has a known local path,"
 * which is a DIFFERENT axis (availability, not ownership) `'notSetUp'`
 * already covers on its own. `'hidden'` (Hide/Unhide round) is the one view
 * that INCLUDES hidden rows on purpose — every other filter excludes them,
 * see `filterHomeRigRows`.
 */
export type RigsRailFilter = 'all' | 'local' | 'shared' | 'notSetUp' | 'hidden';
/** `'recent'` is `buildHomeRigRows`'s own existing order (local rows by recency, relay-only trailing alphabetically) — not a re-sort, just the default left alone. `'name'` re-sorts every row alphabetically regardless of kind. */
export type RigsRailSort = 'recent' | 'name';

export type RigsRailView = {
  filter: RigsRailFilter;
  sort: RigsRailSort;
};

export const DEFAULT_RIGS_RAIL_VIEW: RigsRailView = { filter: 'all', sort: 'recent' };

/**
 * File-navigator redesign (§5, working-set sort + filters; renamed/re-specced
 * §3.4 in the v2 round): the file tree's own sort/filter choice, per rig
 * (unlike `rigsRailView` above, a person's taste for "what am I working on"
 * genuinely differs rig to rig). `'smart'` is the default — frecency
 * blending the user's own opens with file change times plus an unseen boost
 * (`shared/rig/tree-view.ts`'s `frecencyScore`/`UNSEEN_BOOST`, pure and
 * tested), content-only by construction. `'modified'`/`'name'` are the old
 * `'newest'`/`'alphabetical'` renamed to match the header dropdown's own
 * labels exactly (§3.1). The old standalone `'unseenFirst'` mode is gone —
 * folded into Smart's boost instead.
 */
export type FileTreeSort = 'smart' | 'modified' | 'name';
/**
 * §3.1: the header's old All/Agents/Unseen radio group is gone — "Changed by
 * agents" now surfaces as reasons inside Suggested, not as a tree filter, so
 * `'agents'` is gone too. `'unseen'` is what the header's contextual "N new"
 * chip toggles into.
 */
export type FileTreeFilter = 'all' | 'unseen';

export type FileTreeView = {
  sort: FileTreeSort;
  filter: FileTreeFilter;
};

export const DEFAULT_FILE_TREE_VIEW: FileTreeView = { sort: 'smart', filter: 'all' };

export type RigSettings = {
  version: 1;
  /** `null` = no explicit choice yet; the renderer falls back to system preference. */
  theme: 'dark' | 'light' | null;
  chatPanelWidth: number | null;
  chatPanelCollapsed: boolean;
  /** Binding id → provider id, so a rig's chat reopens on the harness it was last talking to. */
  lastHarnessByRig: Record<string, string>;
  /**
   * The provider id of the most recently STARTED session across all rigs —
   * the global fallback behind `lastHarnessByRig` (harness-default round:
   * a brand-new rig inherits the user's actual preference signal instead of
   * whichever agent happened to win the probe race). Written alongside the
   * per-rig entry on every session start; null until a first session ever
   * starts.
   */
  lastHarness: string | null;
  /**
   * Last KNOWN probe outcome: the agent provider ids whose runnability
   * probe most recently reported `available` (main persists this whenever
   * the live probe set changes — see `main/rig/agent-runnability.ts`).
   * Installed CLIs don't vanish between launches, so on boot these are
   * treated as available-for-DEFAULT-SELECTION immediately, while the live
   * probe re-verifies in the background and corrects the set if it changed.
   * Never used to render the picker's option list — that stays honest to
   * the live probe.
   */
  lastKnownRunnableAgents: string[];
  /**
   * Provider id → the last model/effort tier picked for that harness —
   * global (not per-rig), since "I like Sonnet on Claude" isn't a
   * per-workspace preference. Applied once, automatically, when a brand
   * new live session's model/effort options first arrive (never on a
   * resumed session, which already carries its own past choice) — see
   * `renderer/features/chat/model-preference.ts` and
   * `RigChatStore`'s own header comment on the reaction that reads these.
   */
  lastModelByHarness: Record<string, string>;
  lastEffortByHarness: Record<string, string>;
  /**
   * Round: permission-mode persistence — same shape and same auto-apply
   * path as model/effort above, with one deliberate exception: a
   * DANGEROUS mode (`isDangerousMode`, `renderer/features/chat/
   * permission-mode.ts`) is never written here. Every-session-reset stays
   * the rule for a mode that lets the agent act without asking; only a
   * SAFE pick becomes a remembered "usual preference" — see
   * `RigChatStore.setMode`'s own comment.
   */
  lastModeByHarness: Record<string, string>;
  /**
   * Binding id → open chat tabs, so "tabs should just come back" on the next
   * open of the same rig. Lives here (not a `rig_sessions` column) because
   * it's view state with its own lifecycle — which sessions are *currently
   * open in the strip* — distinct from `rig_sessions` itself (session
   * existence/persistence, Round B), the same way `lastHarnessByRig` is
   * view state and not a session-table column either.
   */
  lastOpenTabsByRig: Record<string, RigOpenTabsState>;
  /**
   * Round H2's onboarding gate. This in-memory default is only what a
   * genuinely fresh install (no settings.json at all) starts as — an
   * EXISTING settings.json that predates this field defaults it to `true`
   * on read instead (`main/rig/settings.ts`'s `normalizeSettings`), the
   * same "the file's own presence is the marker" philosophy `importLegacy`
   * already uses: an existing user must never see onboarding retroactively
   * just because this field didn't exist in their file yet.
   */
  hasSeenOnboarding: boolean;
  /**
   * The first run's version this install has finished (`FIRST_RUN_VERSION`),
   * 0 before any. Separate from `hasSeenOnboarding`, the old wizard's flag:
   * someone who saw that one still gets the new first run once, as a
   * returning user ("Welcome back, meet your new Home").
   */
  firstRunSeen: number;
  /** Where an unfinished first run stopped, so a quit resumes there. `null` when none is under way. */
  firstRunProgress: FirstRunProgress | null;
  /**
   * The person's private Home space (its binding id): where Rig runs work
   * that has no space of its own, such as a Feed card's Send or an unbound
   * Start. Made once, after Set up (`orch/home-space.ts`); `null` until then.
   */
  homeSpaceId: string | null;
  /**
   * Settings › Advanced › Debug mode: tools for testing Rig itself, such as
   * replaying the first run and simulating accounts. Dev builds have them anyway.
   */
  debugMode: boolean;
  /** The rigs rail's own filter/sort choice — global, not per-rig (same "a plain preference" shape as `theme`, replaced wholesale on `set()`, not merged at a key level). */
  rigsRailView: RigsRailView;
  /**
   * Round: make app updates visible. ms epoch of the last time a version
   * check genuinely RESOLVED (found an update, or confirmed none) —
   * written by `main/core/updates/update-service.ts` itself, not the
   * renderer, so "checked Xh ago" survives a relaunch honestly even if
   * Settings → About was never opened this session. `null` until the
   * first check this install has ever completed.
   */
  updateLastCheckedAt: number | null;
  /**
   * The version string of the last downloaded-and-ready update the "Rig
   * X is ready" toast already announced — so a relaunch (or a second
   * mount of the toast watcher) never re-shows it for the SAME version,
   * while a genuinely newer one downloaded later still gets its own
   * toast. `null` until the first update this install has ever announced.
   */
  updateAnnouncedVersion: string | null;
  /**
   * Hide round: a rig row hidden from the rail's normal views — purely a
   * local display preference (no relay call, nothing touched on disk for
   * the rig itself), same "bindingId-keyed map" shape as `lastHarnessByRig`/
   * `lastOpenTabsByRig` above, merged at the key level on `set()` for the
   * same reason those are: one rig's hide/unhide must never clobber
   * another's. Absence of a key (not just `false`) means "not hidden" —
   * `filterHomeRigRows` treats both the same way.
   */
  hiddenByRig: Record<string, boolean>;
  /**
   * File-navigator redesign (`docs/file-navigator-design.md` §1): the tree's
   * "Show system files" toggle — `rig.toml`, `.rig/`, and other dotfiles/
   * dot-dirs are hidden by default. Same "plain global preference, replaced
   * wholesale" shape as `theme`/`rigsRailView` above, not per-rig — a
   * reader's taste for seeing system files isn't scoped to one workspace.
   */
  showSystemFiles: boolean;
  /**
   * File-navigator redesign (§3, card rail): user-pinned file paths, per rig
   * — an ordered list (pin order, most-recently-pinned last), same
   * bindingId-keyed shape as `hiddenByRig`/`lastOpenTabsByRig` above, merged
   * at the key level on `set()` for the same reason those are.
   */
  pinnedPathsByRig: Record<string, string[]>;
  /** File-navigator redesign (§5): the tree's own sort/filter choice, per rig — see `FileTreeView`'s own comment. */
  fileTreeViewByRig: Record<string, FileTreeView>;
  /**
   * Comment-agent permission relay: when true, every tool-call permission a
   * headless `@mention` turn raises is resolved immediately with its plain
   * `allow_once` option (never the provider's `allow_always`) instead of
   * being posted to the thread — see `main/rig/comment-agent.ts`'s
   * `publishPermissions`. A plain global preference, replaced wholesale on
   * `set()`, not merged — same shape as `theme`/`showSystemFiles` above, not
   * per-rig: this is a machine-wide risk tradeoff, not a workspace taste.
   * Default `false` — comment text arrives from collaborators and is
   * untrusted, so an agent acting on it without asking is opt-in only. See
   * `main/rig/comment-agent-auto-approve.ts`'s existing read-only `rig
   * context` auto-approve, which stays active regardless of this setting.
   */
  autoApproveAgentActions: boolean;
  /**
   * Paintbrush (`renderer/features/docs/paintbrush`): the provider id last
   * chosen in the header's agent dropdown — a plain global preference,
   * replaced wholesale on `set()`, same shape as `lastHarness` above (not
   * per-rig: which agent someone reaches for to edit inline isn't a
   * workspace taste). `null` until the reader ever opens the dropdown.
   * Deliberately separate from `lastHarness`/`lastHarnessByRig`, which are
   * the CHAT panel's own harness memory — paintbrush mode itself (on/off)
   * is per-window UI state and is never persisted here at all.
   */
  paintbrushAgent: string | null;
  /**
   * Spaces: on for everyone since 0.4.3, no longer switchable. Kept so older
   * settings files load; `normalizeSettings` always reads it as `true`.
   */
  spacesEnabled: boolean;
  /** Set once the 0.4.3 "Spaces on by default" switch has been applied to this settings file. */
  spacesDefaultOnApplied: boolean;
  /**
   * "Room sees", per space (binding id): how much of your agents' work the
   * other members see. A space missing here is at the default
   * (`shared/spaces/room-sees.ts`). Only ever read on this computer.
   */
  spacesRoomSees: Record<string, RoomSees>;
  /** "Room sees" for a space with no pick of its own in `spacesRoomSees` (Settings › Spaces). */
  spacesRoomSeesDefault: RoomSees;
  /**
   * Settings › Spaces › Chat view: 'flow' keeps one timeline; 'threads' folds
   * every reply under the message it answers. Only changes what you see.
   */
  spacesChatView: SpacesChatView;
  /**
   * Settings › Spaces › Show plain rigs: Home lists rigs that aren't spaces,
   * with a New button, and Welcome's Start fresh makes one. Off by default:
   * a space is the one thing to make and join.
   */
  showPlainRigs: boolean;
  /**
   * Spaces: keep each space's last Room on disk (`rig_room_cache`, see
   * rig/docs/room-disk-cache-spec.md), so the first open after launch shows
   * it at once and only catches up. On by default since 0.4.9.
   */
  spacesRoomDiskCache: boolean;
  /**
   * Room themes (rig/docs/room-themes-spec.md): the Room fetches the relay's
   * themes only while this is on. On by default since 0.4.9; read live, so
   * toggling it takes effect in open Rooms without a reload.
   */
  roomThemesEnabled: boolean;
  /**
   * Settings › General › Open Rig when you log in (`main/app/open-at-login.ts`): Rig starts with
   * the computer, with no window, so work on a schedule in a space runs without anyone opening
   * Rig first. On by default, and for a settings file from before it existed.
   */
  openAtLogin: boolean;
  /**
   * Settings › Advanced › Rig Alpha: Rig reading the person's tools on its own
   * with their Claude (on open, every hour, on wake). Off by default. A read
   * they ask for (the first run's, Catch me up) runs either way.
   */
  alphaEnabled: boolean;
  /**
   * The new Home (rig README §2: the rail of what's being done, the chat with
   * Rig, and the Feed of what to do next). On by default; a settings file from
   * before 0.4.21 gets it once (`newHomeDefaultOnApplied`), after which turning
   * it off sticks. Read live, so toggling it swaps Home without a reload.
   */
  newHomeEnabled: boolean;
  /**
   * Set once the 0.4.21 "new Home on for everyone" switch has been applied to
   * this settings file, so `normalizeSettings` turns it on only once.
   */
  newHomeDefaultOnApplied: boolean;
  /**
   * Set once the 0.4.9 "disk cache and Room themes on by default" switch has
   * been applied to this settings file. Earlier builds saved `false` for both
   * for everyone who never touched them, so `normalizeSettings` turns both on
   * once for a file without this; after that the saved values are respected.
   */
  cacheAndThemesDefaultOnApplied: boolean;
  /**
   * Pages signed in from a browser (board 18): per site, which browser
   * profile it came from and its hosts (never cookie values), "Keep in step",
   * and what rig last saw of macOS's permissions. Main writes it alone.
   */
  pageSignIns: PageSignInsState;
  /** Settings › Notifications: this computer's delivery preferences (`shared/rig/notifications.ts`). */
  notifications: NotificationPrefs;
  /**
   * Relay account id → the newest notification id this computer has
   * handled, so a restart never replays banners (`main/rig/notifications/
   * service.ts`). Per account: switching accounts keeps each one's place.
   */
  notificationCursorByAccount: Record<string, string>;
};

export const DEFAULT_RIG_SETTINGS: RigSettings = {
  version: RIG_SETTINGS_VERSION,
  theme: null,
  chatPanelWidth: null,
  chatPanelCollapsed: false,
  lastHarnessByRig: {},
  lastHarness: null,
  lastKnownRunnableAgents: [],
  lastModelByHarness: {},
  lastEffortByHarness: {},
  lastModeByHarness: {},
  lastOpenTabsByRig: {},
  hasSeenOnboarding: false,
  firstRunSeen: 0,
  firstRunProgress: null,
  homeSpaceId: null,
  debugMode: false,
  rigsRailView: DEFAULT_RIGS_RAIL_VIEW,
  updateLastCheckedAt: null,
  updateAnnouncedVersion: null,
  hiddenByRig: {},
  showSystemFiles: false,
  pinnedPathsByRig: {},
  fileTreeViewByRig: {},
  autoApproveAgentActions: false,
  paintbrushAgent: null,
  spacesEnabled: true,
  spacesDefaultOnApplied: true,
  showPlainRigs: false,
  spacesRoomSees: {},
  spacesRoomSeesDefault: DEFAULT_ROOM_SEES,
  spacesChatView: 'flow',
  spacesRoomDiskCache: true,
  openAtLogin: true,
  alphaEnabled: false,
  newHomeEnabled: true,
  newHomeDefaultOnApplied: true,
  roomThemesEnabled: true,
  cacheAndThemesDefaultOnApplied: true,
  pageSignIns: DEFAULT_PAGE_SIGN_INS,
  notifications: DEFAULT_NOTIFICATION_PREFS,
  notificationCursorByAccount: {},
};

/** The subset of legacy localStorage values the renderer can hand to `importLegacy`. */
export type RigSettingsLegacyImport = Partial<{
  theme: 'dark' | 'light';
  chatPanelWidth: number;
  chatPanelCollapsed: boolean;
}>;

/** What the renderer may actually change. `version` is main's to own. */
/** How a space's chat lays out replies (Settings › Spaces › Chat view). */
export type SpacesChatView = 'flow' | 'threads';

export type RigSettingsPatch = Partial<Omit<RigSettings, 'version'>>;

/** Broadcast on every successful `set`/`importLegacy`, carrying the new full settings. */
export const rigSettingsChangedChannel = defineEvent<RigSettings>('rig:settings-changed');
