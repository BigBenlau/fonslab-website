import copy from "./copy.json";

export type Locale = "zh" | "en";
export type Labels = Record<keyof typeof copy, string>;

export function labels(locale: Locale): Labels {
  return Object.fromEntries(
    Object.entries(copy).map(([key, value]) => [key, value[locale]])
  ) as Labels;
}

export function basePath(locale: Locale) {
  return locale === "zh" ? "/zh/" : "/";
}

export const networkNames = {
  ethereum: "Ethereum Mainnet",
  hypercore: "Hyperliquid HyperCore",
};
