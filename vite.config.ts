import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { execSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { ABOUT, HOME, NAME, TAGLINE } from "./src/name";

/**
 * A stamp that changes whenever the data might have.
 *
 * Vite content-hashes the JS and CSS it builds, so a new bundle is always
 * fetched. Everything under public/ keeps its own name: data/borders/world_1815
 * .geojson is the same URL before and after the file behind it is rebuilt. A
 * returning visitor therefore kept whatever their browser had cached, which
 * meant border corrections, a smoother rebuild and a fresh Wikidata import
 * could all ship and the map on screen would not move.
 *
 * The commit is the right stamp: it changes exactly when the repository does,
 * and it is the same for everyone so the cache is shared rather than busted per
 * visit. Falling back to the build time is only for a checkout without git.
 */
function buildStamp(): string {
  try {
    return execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
  } catch {
    return String(Date.now());
  }
}

/** The file a phone reads to put the app on its home screen. */
function installFile(): Plugin {
  const text = JSON.stringify({
    name: NAME, short_name: NAME, description: ABOUT, start_url: "./", scope: "./", id: "./", display: "standalone",
    background_color: "#0a0e13", theme_color: "#0a0e13", categories: ["education", "entertainment"],
    icons: [
      { src: "icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "icon-512-mask.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  });
  return { name: "install-file", generateBundle() { this.emitFile({ type: "asset", fileName: "app.webmanifest", source: text }); } };
}

/** GitHub Pages takes at most 1 GB. Says how big the site is after each build, and warns early. */
function sizeWatch(): Plugin {
  let out = "dist";
  const size = (d: string): number => readdirSync(d, { withFileTypes: true }).reduce((n, f) => n + (f.isDirectory() ? size(join(d, f.name)) : statSync(join(d, f.name)).size), 0);
  return {
    name: "size-watch",
    configResolved(c) { out = c.build.outDir; },
    closeBundle() {
      if (!existsSync(out)) return;
      const mb = Math.round(size(out) / 1e6);
      if (mb > 850) this.warn(`The site is ${mb} MB. GitHub Pages stops at 1000 MB.`);
      else console.log(`The site is ${mb} MB of the 1000 MB that GitHub Pages allows.`);
    },
  };
}

// BASE_PATH lets GitHub Pages serve the app from /<repo>/.
// Locally it stays "/". Data files are fetched with import.meta.env.BASE_URL
// so both environments resolve the same way.
export default defineConfig({
  base: process.env.BASE_PATH ?? "/",
  plugins: [react(), { name: "app-name", transformIndexHtml: (h) => h.replaceAll("%NAME%", NAME).replaceAll("%TAGLINE%", TAGLINE).replaceAll("%ABOUT%", ABOUT).replaceAll("%HOME%", HOME) }, installFile(), sizeWatch()],
  define: {
    __BUILD_STAMP__: JSON.stringify(buildStamp()),
  },
  build: {
    outDir: "dist",
    chunkSizeWarningLimit: 1200,
  },
});
