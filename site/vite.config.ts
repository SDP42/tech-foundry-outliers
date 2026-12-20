import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Relative base + hash routes: the built site works from any folder or static host.
export default defineConfig({ base: './', plugins: [react()], build: { chunkSizeWarningLimit: 800 } });
