import { connect } from "node:net";

import { CLOSED_PORT } from "./env";

/**
 * Preflight: the "API unavailable" tests point a web server at CLOSED_PORT and expect
 * the connection to be refused. If something is listening there, those tests would be
 * testing that program instead, so stop before any test runs.
 *
 * One connection attempt, no polling: a closed local port refuses at once. The timeout
 * only bounds the attempt if the connection is neither accepted nor refused.
 */
export default async function globalSetup(): Promise<void> {
  const outcome = await new Promise<string>((resolve) => {
    const socket = connect({ host: "127.0.0.1", port: CLOSED_PORT });
    socket.setTimeout(2_000);
    socket.once("connect", () => {
      socket.destroy();
      resolve("accepting connections");
    });
    socket.once("timeout", () => {
      socket.destroy();
      resolve("not answering (neither accepted nor refused)");
    });
    socket.once("error", (error: NodeJS.ErrnoException) => resolve(error.code ?? error.message));
  });

  if (outcome !== "ECONNREFUSED") {
    throw new Error(
      `E2E preflight: port ${CLOSED_PORT} must refuse connections to stand in for an unavailable API, ` +
        `but it is ${outcome}. Stop whatever uses it, or set E2E_CLOSED_PORT to a free port.`,
    );
  }
}
