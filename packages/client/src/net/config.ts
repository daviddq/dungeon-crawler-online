// Server URL: ?server= > VITE_SERVER_URL > ws://<same host>:2567.
export function defaultServerUrl(params = new URLSearchParams(window.location.search)): string {
  return params.get('server') ?? (import.meta.env.VITE_SERVER_URL as string | undefined) ?? `ws://${window.location.hostname}:2567`;
}

/** The HTTP API lives on the same server as the WebSocket. */
export function httpBaseFromWs(wsUrl: string): string {
  return wsUrl.trim().replace(/^ws(s?):\/\//i, 'http$1://').replace(/\/+$/, '');
}

/** Map the editor leaves in localStorage for "Test offline" (index.html?testmap). */
export const EDITOR_TEST_MAP_KEY = 'dungeon.editor.testMap';
