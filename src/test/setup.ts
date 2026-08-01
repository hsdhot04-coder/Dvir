import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => {
  cleanup();
});

// jsdom does not always implement crypto.randomUUID. Ids only need to be
// unique within a test run, so a counter is enough.
const cryptoRef = globalThis.crypto as Crypto | undefined;
if (cryptoRef && typeof cryptoRef.randomUUID !== 'function') {
  let counter = 0;
  Object.defineProperty(cryptoRef, 'randomUUID', {
    configurable: true,
    value: () => {
      counter += 1;
      return `00000000-0000-4000-8000-${String(counter).padStart(12, '0')}` as `${string}-${string}-${string}-${string}-${string}`;
    },
  });
}
