// Integration tests require an explicitly prepared local synthetic database.
export default {
  test: {
    include: ["apps/web/tests/collaboration/*.integration.test.ts"],
  },
};
