// URL del servidor: ?server= > VITE_SERVER_URL > ws://<mismo host>:2567.
export function defaultServerUrl(params = new URLSearchParams(window.location.search)): string {
  return params.get('server') ?? (import.meta.env.VITE_SERVER_URL as string | undefined) ?? `ws://${window.location.hostname}:2567`;
}

/** La API HTTP vive en el mismo servidor que el WebSocket. */
export function httpBaseFromWs(wsUrl: string): string {
  return wsUrl.trim().replace(/^ws(s?):\/\//i, 'http$1://').replace(/\/+$/, '');
}

/** Mapa que deja el editor en localStorage para "Probar offline" (index.html?testmap). */
export const EDITOR_TEST_MAP_KEY = 'dungeon.editor.testMap';
