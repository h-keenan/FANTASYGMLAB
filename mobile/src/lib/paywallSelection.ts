/** The plan selected after the offering is (re)loaded: the person's pick if that package is still offered, else the default. */
export function keepSelectedPackage(picked: string | null, packages: ReadonlyArray<{ identifier: string }>, fallback: string | null): string | null {
  if (picked != null && packages.some((p) => p.identifier === picked)) return picked;
  return fallback;
}
