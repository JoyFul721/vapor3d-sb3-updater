import { defineConfig } from 'vite';

const proxy = {
  '/github-release': {
    target: 'https://github.com',
    changeOrigin: true,
    followRedirects: true,
    rewrite: (path) => path.replace(/^\/github-release/, ''),
  },
  '/ccw-api': {
    target: 'https://bfs-web.ccw.site',
    changeOrigin: true,
    rewrite: (path) => path.replace(/^\/ccw-api/, ''),
  },
};

export default defineConfig({
  base: '/vapor3d-sb3-updater/',
  server: { proxy },
  preview: { proxy },
});