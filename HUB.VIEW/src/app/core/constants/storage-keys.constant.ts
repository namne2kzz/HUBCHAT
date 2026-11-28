/** localStorage keys used throughout the app. Centralised to avoid typos. */
export const StorageKeys = {
  accessToken:  'hub_access_token',
  refreshToken: 'hub_refresh_token',
  userProfile:  'hub_user_profile',
  theme:        'hub_theme',
  /** Chosen accent hue, independent of light/dark (see ThemeService.accent). */
  accent:       'hub_accent',
  activeWorkspace: 'hub_active_workspace',
  /** Recently opened channel ids, newest first — the welcome screen's "Recently visited". */
  recentChannels: 'hub_recent_channels',
} as const;
