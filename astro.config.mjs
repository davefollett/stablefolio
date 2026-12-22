import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";

export default defineConfig({
  output: "server",
  // Sessions are handled by Better Auth in D1, so we don't need Astro's KV session store
  session: false,
  adapter: cloudflare({
    // Avoid auto-provisioning a Cloudflare Images binding until image transforms are needed
    imageService: "passthrough",
  }),
});
