// The page a path belongs to, for things that should happen once per page
// (the load screen, resetting the top bar) rather than on every address change.
// An open photo (/gallery/<id>) is still the Gallery page.
export function pagePath(pathname) {
  return pathname.startsWith('/gallery/') ? '/gallery' : pathname
}
