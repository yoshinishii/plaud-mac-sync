// PLAUD API のリージョン別ベース URL。
// openplaud/openplaud の src/lib/plaud/servers.ts から。
// 多くのユーザーは global (api.plaud.ai) で足りる。

export const REGIONS = {
  global: "https://api.plaud.ai",
  eu: "https://api-euc1.plaud.ai",
  apac: "https://api-apse1.plaud.ai",
} as const;

export type Region = keyof typeof REGIONS;

export function isRegion(value: string): value is Region {
  return value in REGIONS;
}

export function regionBaseUrl(region: Region): string {
  return REGIONS[region];
}
