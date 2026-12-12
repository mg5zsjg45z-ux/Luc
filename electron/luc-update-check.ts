/**
 * Luc: pure helpers for the self-updater (no Electron imports, so they can be
 * unit-tested). Releases are tagged `luc-v<version>-build<N>` by the
 * "Luc - instalador Windows" workflow; N grows with every build.
 */
export const LUC_RELEASES_API =
  'https://api.github.com/repos/mg5zsjg45z-ux/Luc/releases/latest';
export const LUC_DOWNLOAD_PREFIX =
  'https://github.com/mg5zsjg45z-ux/Luc/releases/download/';
export const LUC_INSTALLER_ASSET = 'Luc-Setup.exe';

export interface LucReleaseInfo {
  build: number;
  tag: string;
  downloadUrl: string;
  /** Lowercase hex SHA-256 published by GitHub for the installer asset. */
  sha256: string;
}

export const parseBuildFromTag = (tag: unknown): number | null => {
  if (typeof tag !== 'string') {
    return null;
  }
  const match = /^luc-v\d+\.\d+\.\d+-build(\d{1,9})$/.exec(tag);
  return match ? Number(match[1]) : null;
};

/** Returns the release info when the API answer describes a usable release. */
export const parseLatestRelease = (data: unknown): LucReleaseInfo | null => {
  const rel = data as {
    tag_name?: unknown;
    draft?: unknown;
    prerelease?: unknown;
    assets?: { name?: unknown; browser_download_url?: unknown; digest?: unknown }[];
  } | null;
  if (!rel || rel.draft === true || rel.prerelease === true) {
    return null;
  }
  const build = parseBuildFromTag(rel.tag_name);
  const asset = Array.isArray(rel.assets)
    ? rel.assets.find((a) => !!a && a.name === LUC_INSTALLER_ASSET)
    : undefined;
  const url = asset?.browser_download_url;
  const digest = asset?.digest;
  const sha256 =
    typeof digest === 'string' && /^sha256:[0-9a-fA-F]{64}$/.test(digest)
      ? digest.slice(7).toLowerCase()
      : null;
  // Only our own repository's release files, and only with a published hash.
  if (
    build === null ||
    typeof url !== 'string' ||
    !url.startsWith(LUC_DOWNLOAD_PREFIX) ||
    sha256 === null
  ) {
    return null;
  }
  return { build, tag: rel.tag_name as string, downloadUrl: url, sha256 };
};

export const isNewerBuild = (currentBuild: unknown, latestBuild: number): boolean =>
  typeof currentBuild === 'number' &&
  Number.isFinite(currentBuild) &&
  latestBuild > currentBuild;

/** Hosts GitHub serves release files from (after the redirect from github.com). */
const ALLOWED_DOWNLOAD_HOSTS = new Set([
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);

/** True when the final (post-redirect) download URL is https on a GitHub host. */
export const isAllowedDownloadUrl = (url: unknown): boolean => {
  if (typeof url !== 'string') {
    return false;
  }
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && ALLOWED_DOWNLOAD_HOSTS.has(u.hostname);
  } catch {
    return false;
  }
};

export type LucUpdateStatus =
  | { state: 'unsupported' }
  | { state: 'uptodate' }
  | { state: 'available'; build: number }
  | { state: 'error' };
