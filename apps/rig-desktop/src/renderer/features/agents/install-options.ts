/** How an agent's install and sign-in are offered: Settings › Agents and the first run's Set up step. */

/**
 * The install commands to show for one agent. Ways that need a program this
 * Mac lacks (npm with no Node) drop out while another way is left; of the
 * rest, the recommended ones when the plugin names any, else all of them.
 */
export function preferredInstallOptions<T extends { recommended?: boolean; missingTool?: string }>(
  options: readonly T[]
): T[] {
  const usable = options.filter((option) => !option.missingTool);
  const pool = usable.length > 0 ? usable : [...options];
  const recommended = pool.filter((option) => option.recommended);
  return recommended.length > 0 ? recommended : pool;
}

/**
 * Whether an installed agent has its own CLI sign-in flow. When it does,
 * `AgentSignInDialog` (`features/agents/agent-sign-in-dialog.tsx`) runs that
 * login (`claude auth login` for Claude) in an embedded terminal, from
 * Settings › Agents, the agents' warnings and the first run's Set up step.
 */
export function hasCliLogin(capabilities: { auth: { kind: string } }): boolean {
  return capabilities.auth.kind === 'supported';
}
