import 'fake-indexeddb/auto';

// Stub chrome API surface used by units under test.
// Individual tests override specific methods as needed.
(globalThis as any).chrome = {
  storage: {
    local: {
      get: async () => ({}),
      set: async () => {},
      remove: async () => {},
    },
    onChanged: { addListener: () => {} },
  },
  runtime: {
    sendMessage: async () => ({}),
    onMessage: { addListener: () => {} },
    lastError: undefined,
  },
  contextMenus: {
    create: () => {},
    onClicked: { addListener: () => {} },
  },
  tabs: { sendMessage: async () => ({}) },
};
