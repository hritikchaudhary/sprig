// Both runners call this before connecting. Do not infer test permissions
// from DATABASE_URL or pass driver options that could redirect a connection.
export function testDatabase(temporary, application) {
  const error = new Error(
    "Set TEST_DATABASE_URL to a separate disposable loopback Postgres database named sprig_test.",
  );
  let target;
  try {
    target = new URL(temporary);
  } catch {
    throw error;
  }
  if (
    !["postgres:", "postgresql:"].includes(target.protocol) ||
    !["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) ||
    !/^\/sprig_test(?:_[a-z0-9_]+)?$/.test(target.pathname) ||
    target.search ||
    target.hash
  )
    throw error;
  if (application) {
    let current;
    try {
      current = new URL(application);
    } catch {
      throw error;
    }
    if (target.pathname === current.pathname) throw error;
  }
  return target;
}
