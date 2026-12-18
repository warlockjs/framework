import {
  type TestRequestClient,
  type TestRequestInit,
  createTestRequestClient,
  type testDelete,
  type testGet,
  type testPatch,
  type testPost,
  type testPut,
  type testRequest,
} from "./test-helpers";
import { resolveTestServerUrl } from "./worker-test-server";

/** Structural auth contract: an Auth model satisfies this without a runtime auth import. */
export interface TestAuthenticableUser {
  generateAccessToken(): Promise<{ token: string }>;
  removeAccessToken(token: string): Promise<void>;
}

/** An isolated HTTP client using one real issued access token. */
export type AuthenticatedTestClient = {
  request: typeof testRequest;
  get: typeof testGet;
  post: typeof testPost;
  put: typeof testPut;
  patch: typeof testPatch;
  delete: typeof testDelete;
  /** Revoke only this client's token; fixtures still own their user/data cleanup. */
  dispose(): Promise<void>;
};

/**
 * Issue a real persisted access token and bind it to this client's requests.
 * Authentication middleware still verifies every request; no globals or bypasses
 * are installed. The bound identity takes precedence over per-request headers.
 *
 * Requests go to the shared test server, or through `client` — e.g. the one
 * `createTestHttpServer()` returns (its own `actingAs()` passes it).
 */
export async function actingAs(
  user: TestAuthenticableUser,
  client: TestRequestClient = createTestRequestClient(() => resolveTestServerUrl()),
): Promise<AuthenticatedTestClient> {
  if (process.env.NODE_ENV !== "test") {
    throw new Error(
      `actingAs() requires NODE_ENV="test", but received NODE_ENV=${JSON.stringify(process.env.NODE_ENV)}. Set NODE_ENV=test before creating a test client.`,
    );
  }
  const { token } = await user.generateAccessToken();
  if (!token.trim()) {
    await user.removeAccessToken(token).catch(() => undefined);
    throw new Error("actingAs() requires a non-empty access token.");
  }

  const authorized = (options: TestRequestInit = {}): TestRequestInit => {
    const headers = new Headers(options.headers);
    headers.set("authorization", `Bearer ${token}`);
    return { ...options, headers };
  };

  return {
    request: (path, options) => client.request(path, authorized(options)),
    get: (path, options) => client.get(path, authorized(options)),
    post: (path, body, options) => client.post(path, body, authorized(options)),
    put: (path, body, options) => client.put(path, body, authorized(options)),
    patch: (path, body, options) => client.patch(path, body, authorized(options)),
    delete: (path, options) => client.delete(path, authorized(options)),
    dispose: () => user.removeAccessToken(token),
  };
}
