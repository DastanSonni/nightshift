import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative base so the build also works from a sub-path such as GitHub Pages.
  base: './',
  // Several tests drive whole laps; on a busy machine five seconds is not enough.
  test: { testTimeout: 40000 },
  build: { target: 'es2022', chunkSizeWarningLimit: 6000,
    rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'rapier', test: /rapier3d/ }, { name: 'three', test: /node_modules[\\/]three/ }] } } } },
});
