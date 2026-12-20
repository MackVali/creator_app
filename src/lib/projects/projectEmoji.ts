export function resolveProjectEmoji(
  projectSkillIds: readonly string[],
  taskSkillIds: readonly string[],
  skillIcons: ReadonlyMap<string, string | null>,
  fallback?: string | null,
) {
  for (const id of [...projectSkillIds, ...taskSkillIds]) {
    const icon = skillIcons.get(id)?.trim();
    if (icon) return icon;
  }
  return fallback ?? null;
}
