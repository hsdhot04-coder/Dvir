import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => {
  cleanup();
});

// jsdom's Blob/File do not implement arrayBuffer() or text(), which every file
// provider relies on. Back them with a FileReader so tests exercise the real
// provider code paths rather than a stub.
for (const Ctor of [Blob, File]) {
  const proto = Ctor.prototype as Blob & {
    arrayBuffer?: () => Promise<ArrayBuffer>;
    text?: () => Promise<string>;
  };
  if (typeof proto.arrayBuffer !== 'function') {
    proto.arrayBuffer = function arrayBuffer(this: Blob) {
      return new Promise<ArrayBuffer>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(this);
      });
    };
  }
  if (typeof proto.text !== 'function') {
    proto.text = function text(this: Blob) {
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(this);
      });
    };
  }
}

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
