export function shareAvailability(env: Record<string, unknown>) {
  return {
    facebook: env.SHARE_FACEBOOK === 'true',
    facebookPreview: env.SHARE_FACEBOOK_PREVIEW === 'true',
    youtube: env.SHARE_YOUTUBE === 'true',
    youtubePilot: env.SHARE_YOUTUBE_PILOT === 'true',
    // Public Meta App ID (it is visible in every login URL); desktop Messenger links need it.
    facebookAppId: typeof env.FB_APP_ID === 'string' && /^\d{1,32}$/.test(env.FB_APP_ID) ? env.FB_APP_ID : '',
  };
}
