// The server posts to whatever address a browser hands it, so only the browser
// vendors' push services are accepted.
const HOSTS = ["fcm.googleapis.com", "android.googleapis.com", "web.push.apple.com"];
// Subdomains of these belong to Mozilla, Microsoft (Edge) and Apple.
const SUFFIXES = [".push.services.mozilla.com", ".notify.windows.com", ".push.apple.com"];

export function isPushEndpoint(endpoint: string) {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  return HOSTS.includes(url.hostname) || SUFFIXES.some(suffix => url.hostname.endsWith(suffix));
}
