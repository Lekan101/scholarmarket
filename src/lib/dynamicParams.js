export function getDynamicSegment(params, key) {
  const value = params?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
