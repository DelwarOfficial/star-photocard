import cloudflare from '@astrojs/cloudflare';
import react from '@astrojs/react';
import { defineConfig } from 'astro/config';

export default defineConfig({
  output: 'server',
  // No Astro-managed sessions or image transforms: sharing uses its explicit
  // SHARE_SESSIONS binding, not an auto-provisioned SESSION or IMAGES binding.
  adapter: cloudflare({ imageService: 'passthrough' }),
  session: false,
  integrations: [react()],
  security: { checkOrigin: true },
});
