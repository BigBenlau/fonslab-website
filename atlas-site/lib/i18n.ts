import copy from "./copy.json";
import locales from "./locales.json";

export { locales };
export type Locale = keyof typeof locales;
export const localeCodes = Object.keys(locales) as Locale[];
export type Labels = Record<keyof typeof copy, string>;

export function labels(locale: Locale): Labels {
  return Object.fromEntries(
    Object.entries(copy).map(([key, value]) => [key, value[locale]])
  ) as Labels;
}

export function basePath(locale: Locale) {
  return locales[locale].path;
}

export const networkNames = {
  ethereum: "Ethereum Mainnet",
  hypercore: "Hyperliquid HyperCore",
};
