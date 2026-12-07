import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs';
import path from 'node:path';

interface PkgJson {
  version: string;
}

const pkg: PkgJson = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf-8'),
);

const rawSha = process.env.VITE_BUILD_ID || process.env.GITHUB_SHA || '';
const buildId =
  (rawSha ? rawSha.slice(0, 8) : '') ||
  new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
const builtAt = new Date().toISOString();

function chessQuestPwaPlugin(version: string, currentBuildId: string, currentBuiltAt: string): Plugin {
  let resolvedOutDir = 'dist';

  return {
    name: 'chess-quest-pwa',
    configResolved(config) {
      resolvedOutDir = config.build.outDir;
    },
    closeBundle() {
      const outDirAbs = path.resolve(__dirname, resolvedOutDir);
      if (!fs.existsSync(outDirAbs)) return;

      const versionInfo = {
        version,
        buildId: currentBuildId,
        builtAt: currentBuiltAt,
      };
      fs.writeFileSync(
        path.join(outDirAbs, 'version.json'),
        JSON.stringify(versionInfo, null, 2) + '\n',
        'utf-8',
      );

      const swPath = path.join(outDirAbs, 'sw.js');
      if (fs.existsSync(swPath)) {
        const swContent = fs.readFileSync(swPath, 'utf-8');
        fs.writeFileSync(
          swPath,
          swContent.replace(/__CQ_BUILD_ID__/g, currentBuildId),
          'utf-8',
        );
      }
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), chessQuestPwaPlugin(pkg.version, buildId, builtAt)],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_BUILD_ID__: JSON.stringify(buildId),
    __APP_BUILT_AT__: JSON.stringify(builtAt),
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
});
