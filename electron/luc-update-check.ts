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
/** Small file the installer workflow publishes next to the installer: { tag, sha256 }. */
export const LUC_MANIFEST_ASSET = 'luc-latest.json';
/**
 * Plain download link (github.com, not api.github.com): it has no hourly limit.
 * The API allows only 60 anonymous requests per hour per internet address, which
 * a shared home or mobile connection can use up, and then every check failed.
 */
export const LUC_MANIFEST_URL =
  'https://github.com/mg5zsjg45z-ux/Luc/releases/latest/download/' + LUC_MANIFEST_ASSET;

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

/** Reads luc-latest.json; the installer link is built from the tag, never taken from the file. */
export const parseLatestManifest = (data: unknown): LucReleaseInfo | null => {
  const m = data as { tag?: unknown; sha256?: unknown } | null;
  if (!m || typeof m !== 'object') {
    return null;
  }
  const build = parseBuildFromTag(m.tag);
  const sha256 =
    typeof m.sha256 === 'string' && /^[0-9a-fA-F]{64}$/.test(m.sha256)
      ? m.sha256.toLowerCase()
      : null;
  if (build === null || sha256 === null) {
    return null;
  }
  const tag = m.tag as string;
  return {
    build,
    tag,
    downloadUrl: LUC_DOWNLOAD_PREFIX + tag + '/' + LUC_INSTALLER_ASSET,
    sha256,
  };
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

/** Linux releases are explicitly non-latest, so the Windows latest link stays stable. */
export const LUC_LINUX_RELEASES_API =
  'https://api.github.com/repos/mg5zsjg45z-ux/Luc/releases?per_page=100';
export const LUC_LINUX_INSTALLER_ASSET = 'Luc-Setup-amd64.deb';

export interface LucLinuxReleaseInfo extends LucReleaseInfo {
  version: string;
  revision: string | null;
}

const versionParts = (version: string): number[] | null =>
  /^\d{1,8}\.\d{1,8}\.\d{1,8}$/.test(version)
    ? version.split('.').map(Number)
    : null;

const compareVersions = (a: string, b: string): number | null => {
  const x = versionParts(a);
  const y = versionParts(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) {
    if (x[i] !== y[i]) return Math.sign(x[i] - y[i]);
  }
  return 0;
};

/** Accept only our stable amd64 Debian asset, from the exact matching tag. */
export const parseLatestLinuxRelease = (data: unknown): LucLinuxReleaseInfo | null => {
  if (!Array.isArray(data)) return null;
  const releases: LucLinuxReleaseInfo[] = [];
  for (const item of data) {
    if (!item || typeof item !== 'object' || item.draft !== false || item.prerelease !== false) {
      continue;
    }
    const tag = item.tag_name;
    const match =
      typeof tag === 'string'
        ? /^luc-linux-v(\d{1,8}\.\d{1,8}\.\d{1,8})-build([1-9]\d{0,8})$/.exec(tag)
        : null;
    if (!match || !Array.isArray(item.assets)) continue;
    const url = LUC_DOWNLOAD_PREFIX + tag + '/' + LUC_LINUX_INSTALLER_ASSET;
    const asset = item.assets.find(
      (a: { name?: unknown; browser_download_url?: unknown } | null) =>
        a?.name === LUC_LINUX_INSTALLER_ASSET && a.browser_download_url === url,
    );
    const digest = asset?.digest;
    if (typeof digest !== 'string' || !/^sha256:[0-9a-fA-F]{64}$/.test(digest)) continue;
    releases.push({
      tag,
      version: match[1],
      build: Number(match[2]),
      downloadUrl: url,
      sha256: digest.slice(7).toLowerCase(),
      revision:
        typeof item.target_commitish === 'string' && /^[0-9a-f]{40}$/.test(item.target_commitish)
          ? item.target_commitish
          : null,
    });
  }
  return releases.sort((a, b) => b.build - a.build)[0] ?? null;
};

/** Never downgrade the application version. Local builds may enroll manually. */
export const isLinuxUpdateAvailable = (
  currentBuild: number | null,
  currentVersion: string,
  latest: LucLinuxReleaseInfo,
): boolean => {
  const order = compareVersions(latest.version, currentVersion);
  if (order === null || order < 0) return false;
  if (currentBuild !== null) return isNewerBuild(currentBuild, latest.build);
  // Even when revisions match, a local build needs to install the official
  // package once to obtain a build number for subsequent automatic checks.
  return true;
};
