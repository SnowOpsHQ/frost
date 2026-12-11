/**
 * Linux packaging contract (design doc §4 Phase 7: cross-platform; Phase 7 Task 1). Implemented by
 * `apps/desktop/forge.config.ts`; checked by `apps/desktop/src/__tests__/linux-package-config.test.ts`
 * (config values) and `apps/desktop/scripts/verify-linux-package.mjs` (the built packages, on Linux).
 * Acceptance list: `linux-package.feature.md`.
 *
 * The fuses are `PACKAGED_FUSES` of `macos-package.spec.ts`: one fuse set for every platform.
 *
 * **Unsigned.** frost has no Linux repository key: the deb carries no signature (it is not served
 * from an apt repository) and the AppImage embeds none. Nothing here or in the docs claims otherwise.
 *
 * Self-contained (no imports, erasable TypeScript only) so the verify script can load it with
 * Node's built-in type stripping.
 */

/** The deb's `Package`, the AppImage's name, `/usr/bin/<name>` and `/usr/lib/<name>/`. */
export const LINUX_PACKAGE_NAME = 'frost';

/** The packaged executable (`packagerConfig.executableName`, the same on every platform). */
export const LINUX_EXECUTABLE_NAME = 'frost';

/** x64 only for now; arm64 is a follow-up. */
export const LINUX_ARCHS = ['x64'] as const;
export type LinuxArch = (typeof LINUX_ARCHS)[number];

/** Debian's name for each arch (the control file's `Architecture`, the `.deb` file name). */
export const LINUX_DEB_ARCH = { x64: 'amd64' } as const satisfies Record<LinuxArch, string>;

/** `package.json#license` (SPDX). Debian's control file has no license field. */
export const LINUX_LICENSE = 'AGPL-3.0-only';

/** The freedesktop.org menu categories of the `.desktop` file, in the deb and the AppImage alike. */
export const LINUX_DESKTOP_CATEGORIES = ['Network'] as const;

/** Linux `.deb` (`/usr/share/pixmaps/frost.png`) and AppImage icon under `apps/desktop/`. */
export const LINUX_ICON_FILE = 'assets/icons/icon.png';

/**
 * `@electron-forge/maker-deb` options (electron-installer-debian). `bin` is the executable, since
 * the installer's default is the packaged `package.json#name` (`@app/desktop`). No `scripts`: the
 * deb runs no maintainer scripts (no preinst / postinst / prerm / postrm).
 */
export const LINUX_DEB_OPTIONS = {
  name: LINUX_PACKAGE_NAME,
  bin: LINUX_EXECUTABLE_NAME,
  section: 'web',
  priority: 'optional',
  categories: LINUX_DESKTOP_CATEGORIES,
  maintainer: 'SnowOpsHQ',
  homepage: 'https://github.com/SnowOpsHQ/frost',
} as const;

/** Where the deb installs the app (`dpkg-deb -c`, without the leading `.`). */
export const LINUX_DEB_APP_DIR = `/usr/lib/${LINUX_PACKAGE_NAME}`;
export const LINUX_DEB_BIN_LINK = `/usr/bin/${LINUX_PACKAGE_NAME}`;
export const LINUX_DEB_DESKTOP_FILE = `/usr/share/applications/${LINUX_PACKAGE_NAME}.desktop`;

/**
 * Everything the deb installs: a path ending in `/` is a directory and everything under it, any
 * other path is that one file. Besides these, the deb holds only the directory entries above them
 * (`./`, `./usr/`, `./usr/share/` …). Anything else (another `/usr/bin` entry, a D-Bus or systemd
 * file …) fails `deb-metadata`.
 */
export const LINUX_DEB_INSTALL_PATHS = [
  `${LINUX_DEB_APP_DIR}/`,
  LINUX_DEB_BIN_LINK,
  LINUX_DEB_DESKTOP_FILE,
  `/usr/share/doc/${LINUX_PACKAGE_NAME}/`,
  `/usr/share/lintian/overrides/${LINUX_PACKAGE_NAME}`,
  `/usr/share/pixmaps/${LINUX_PACKAGE_NAME}.png`,
] as const;

/**
 * The only setuid file in the deb: Chromium's sandbox helper, setuid root (mode 4755). Chromium
 * uses it only where unprivileged user namespaces are unavailable; elsewhere it uses the namespace
 * sandbox. The AppImage (mounted `nosuid`) and the zip cannot carry a setuid helper, so they need
 * the namespace sandbox: on stock Ubuntu 23.10+ AppArmor restricts unprivileged user namespaces
 * and they do not start (a known limit, `linux-package.feature.md`). The sandbox is never turned
 * off (`--no-sandbox` is not used anywhere).
 */
export const LINUX_DEB_SETUID_FILES = [`${LINUX_DEB_APP_DIR}/chrome-sandbox`] as const;

/** Inside the extracted AppImage (`squashfs-root/`): the packaged tree, as `@reforged/maker-appimage` lays it out. */
export const LINUX_APPIMAGE_APP_DIR = `usr/lib/${LINUX_PACKAGE_NAME}`;

/**
 * The AppImage runtime (the ELF stub that mounts or extracts the image), pinned to a dated
 * release of AppImage/type2-runtime instead of the maker's default moving `continuous` tag. The
 * maker downloads it without checking it, so the verify script checks that the AppImage starts with
 * exactly these bytes (`sha256` of the first `bytes` bytes).
 */
export const LINUX_APPIMAGE_RUNTIME = {
  x64: {
    url: 'https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-x86_64',
    sha256: '2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d',
    bytes: 944_632,
  },
} as const satisfies Record<LinuxArch, { url: string; sha256: string; bytes: number }>;

/**
 * Everything allowed directly in a packaged app's `resources/`: the app archive, its unpacked side
 * (`app.asar.unpacked/`, holding exactly `PACKAGED_UNPACKED_ALLOWLIST` of `sync-package.spec.ts`:
 * libSQL's native prebuild, Phase 7 Task 7) and the third-party notices (`third-party-notices.ts`
 * `NOTICES_FILE`, an extra resource). Nothing else: in particular no loose `app/` directory.
 */
export const PACKAGED_RESOURCES_ALLOWLIST = ['app.asar', 'app.asar.unpacked', 'THIRD_PARTY_NOTICES'] as const;

/**
 * The top-level entries of `app.asar`: the Vite build output, the app's `package.json`, and
 * `node_modules/` (exactly `PACKAGED_ASAR_NODE_MODULES` of `sync-package.spec.ts`: libSQL's runtime
 * packages, Phase 7 Task 7).
 */
export const PACKAGED_ASAR_TOP_LEVEL = ['.vite', 'node_modules', 'package.json'] as const;

/** A packaged app must still be running this long after launch (no crash, no sandbox abort). */
export const LINUX_LAUNCH_ALIVE_MS = 10_000;

/**
 * Debian package version for `version`: `electron-installer-debian` rewrites a pre-release suffix
 * (`-alpha.1`, `-beta.1`, `-rc.1`, …) with `~` so Debian sorts pre-releases before the final release.
 */
export function linuxDebVersion(version: string): string {
  return version.replace(/(\d)[_.+-]?((RC|rc|pre|dev|beta|alpha)[_.+-]?\d*)$/, '$1~$2');
}

/**
 * Paths under `apps/desktop/out/` that `electron-forge make --platform linux --arch <arch>`
 * produces. `version` is `package.json#version`; the deb name uses `linuxDebVersion(version)`.
 */
export function linuxArtifacts(version: string, arch: LinuxArch) {
  const dir = `${LINUX_PACKAGE_NAME}-linux-${arch}`;
  return {
    /** `electron-forge package` output (the executable is `<packaged>/<LINUX_EXECUTABLE_NAME>`). */
    packaged: dir,
    /** `@electron-forge/maker-zip`; it holds the packaged tree as `<packaged>/`. */
    zip: `make/zip/linux/${arch}/${dir}-${version}.zip`,
    /** `@electron-forge/maker-deb` (electron-installer-debian's `<name>_<debVersion>_<arch>.deb`). */
    deb: `make/deb/${arch}/${LINUX_PACKAGE_NAME}_${linuxDebVersion(version)}_${LINUX_DEB_ARCH[arch]}.deb`,
    /** `@reforged/maker-appimage` (`<productName>-<version>-<arch>.AppImage`). */
    appImage: `make/AppImage/${arch}/${LINUX_PACKAGE_NAME}-${version}-${arch}.AppImage`,
  } as const;
}
