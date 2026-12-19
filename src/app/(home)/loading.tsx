/**
 * No loading fallback for `/`: hail-icon navigation must swap
 * straight to the map with no skeleton and no placeholder bars.
 * Returning null keeps the root layout (dock, provider) mounted
 * and leaves the content area empty until the feed resolves —
 * unlike omitting this file, which would fall through to the
 * generic skeleton in app/loading.tsx. Cold loads behave the
 * same way; the arrived map's own USA overlay covers tile load.
 */
export default function Loading() {
  return null;
}
