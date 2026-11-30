import { type StencilProfile, validateStencilProfile } from './stencil-checks';

const storageKey = 'gerber-studio.stencil-profiles.v1';
// Store bounded scalar manufacturing limits only; never board artwork, filenames or paths.
export function readStencilProfiles(): Record<string, StencilProfile> {
  try {
    const text = localStorage.getItem(storageKey);
    if (!text || text.length > 50000) return {};
    const parsed = JSON.parse(text);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      Array.isArray(parsed) ||
      Object.keys(parsed).length > 20
    )
      return {};
    const profiles: Record<string, StencilProfile> = {};
    for (const [name, value] of Object.entries(parsed)) {
      if (!name.trim() || name.length > 80) continue;
      try {
        validateStencilProfile(value as StencilProfile);
        profiles[name] = value as StencilProfile;
      } catch {
        /* Ignore invalid stored profiles without weakening execution-time validation. */
      }
    }
    return profiles;
  } catch {
    return {};
  }
}
export function saveStencilProfile(
  name: string,
  profile: StencilProfile,
): Record<string, StencilProfile> {
  validateStencilProfile(profile);
  if (!name.trim() || name.trim().length > 80)
    throw new Error('Use a profile name of 1–80 characters.');
  const profiles = { ...readStencilProfiles(), [name.trim()]: profile };
  if (Object.keys(profiles).length > 20) throw new Error('At most 20 saved profiles.');
  localStorage.setItem(storageKey, JSON.stringify(profiles));
  return profiles;
}
