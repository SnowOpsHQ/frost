// Keep the stable tag in the HTML. GitHub's /latest endpoint omits pre-releases.
export const repository = "https://github.com/SnowOpsHQ/frost";
export const version = "0.1.0-alpha.11";
export const tag = `v${version}`;
export const release = `${repository}/releases/tag/${tag}`;
const base = `${repository}/releases/download/${tag}`;
export const checksums = `${base}/SHA256SUMS.txt`;

export const platforms = [
  {
    id: "mac",
    name: "macOS",
    architecture: "Apple silicon",
    signing: "Signed with Developer ID and notarized by Apple.",
    primary: { label: "DMG", url: `${base}/frost-${version}-arm64.dmg` },
    alternate: { label: "ZIP", url: `${base}/frost-darwin-arm64-${version}.zip` },
  },
  {
    id: "windows",
    name: "Windows",
    architecture: "x64",
    signing: "This Windows build is unsigned.",
    primary: { label: "EXE", url: `${base}/frost-${version}-x64-setup.exe` },
    alternate: { label: "ZIP", url: `${base}/frost-win32-x64-${version}.zip` },
  },
  {
    id: "linux",
    name: "Linux",
    architecture: "x64",
    signing: "This Linux build is unsigned.",
    primary: { label: "AppImage", url: `${base}/frost-${version}-x64.AppImage` },
    alternate: { label: "DEB", url: `${base}/frost_${version.replace("-", ".")}_amd64.deb` },
  },
] as const;

export type Platform = (typeof platforms)[number]["id"];
