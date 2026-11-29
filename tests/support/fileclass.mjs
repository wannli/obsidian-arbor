// Supply capabilities explicitly: this fake must never authorize an operation
// merely because a suite forgot to model it. Scenario state and failures stay local.
export function fakeFileclass(api, settings = {}) {
  // Preserve identity: scenarios deliberately replace methods during a session.
  if (api.version === undefined) api.version = '1.1';
  return {
    api,
    settings: { classFilesPath: 'Classes', fileClassAlias: 'kind', ...settings },
  };
}
