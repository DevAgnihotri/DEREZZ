/** Ports and addresses shared by playwright.config.ts and the tests. No imports. */

const port = (name: string, fallback: number) => Number(process.env[name] ?? fallback);

export const API_PORT = port("E2E_API_PORT", 8799);
export const WEB_PORT = port("E2E_WEB_PORT", 3799);
// A second web server whose API address is a closed port: the "API unavailable" case,
// without stopping the API that the other tests share.
export const WEB_NO_API_PORT = port("E2E_WEB_NO_API_PORT", 3798);
// Reserved for the suite and never listened on, so connections are refused (the API is
// "down"). Not a port on the Fetch standard's blocked list (1, 9, ...), which fetch()
// rejects before connecting: that looks like an interrupted call, not a stopped API.
export const CLOSED_PORT = port("E2E_CLOSED_PORT", 8798);

export const API_URL = `http://127.0.0.1:${API_PORT}`;
export const WEB_URL = `http://127.0.0.1:${WEB_PORT}`;
export const WEB_NO_API_URL = `http://127.0.0.1:${WEB_NO_API_PORT}`;
