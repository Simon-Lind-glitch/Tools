import { defineConfig } from 'vite';

// Relative base so the built site works under GitHub Pages project paths
// (https://<user>.github.io/<repo>/) without hard-coding the repo name.
export default defineConfig({
  base: './',
  server: {
    host: true, // listen on 0.0.0.0 so the devcontainer-forwarded port works
    port: 5173
  },
  preview: {
    host: true,
    port: 4173
  }
});
