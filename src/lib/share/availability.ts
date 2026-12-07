export function shareAvailability(env: Record<string, unknown>) {
  return {
    facebook: env.SHARE_FACEBOOK === 'true',
    youtube: env.SHARE_YOUTUBE === 'true',
    youtubePilot: env.SHARE_YOUTUBE_PILOT === 'true',
  };
}
