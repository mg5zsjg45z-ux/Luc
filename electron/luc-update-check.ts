/**
 * Luc: pure helpers for the self-updater (no Electron imports, so they can be
 * unit-tested). Releases are tagged `luc-v<version>-build<N>` by the
 * "Luc - instalador Windows" workflow; N grows with every build.
 */
export const LUC_RELEASES_API =
  'https://api.github.com/repos/mg5zsjg45z-ux/Luc/releases/latest';
export const LUC_INSTALLER_ASSET = 'Luc-Setup.exe';

export interface LucReleaseInfo {
  build: number;
  tag: string;
  downloadUrl: string;
}

export const parseBuildFromTag = (tag: unknown): number | null => {
  if (typeof tag !== 'string') {
    return null;
  }
  const match = /-build(\d+)$/.exec(tag);
  return match ? Number(match[1]) : null;
};

/** Returns the release info when the API answer describes a usable release. */
export const parseLatestRelease = (data: unknown): LucReleaseInfo | null => {
  const rel = data as {
    tag_name?: unknown;
    draft?: unknown;
    prerelease?: unknown;
    assets?: { name?: unknown; browser_download_url?: unknown }[];
  } | null;
  if (!rel || rel.draft === true || rel.prerelease === true) {
    return null;
  }
  const build = parseBuildFromTag(rel.tag_name);
  const asset = rel.assets?.find((a) => a.name === LUC_INSTALLER_ASSET);
  const url = asset?.browser_download_url;
  if (build === null || typeof url !== 'string' || !url.startsWith('https://')) {
    return null;
  }
  return { build, tag: rel.tag_name as string, downloadUrl: url };
};

export const isNewerBuild = (currentBuild: unknown, latestBuild: number): boolean =>
  typeof currentBuild === 'number' &&
  Number.isFinite(currentBuild) &&
  latestBuild > currentBuild;
