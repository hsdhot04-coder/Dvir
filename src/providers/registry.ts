import type { TransactionProvider } from './types';
import { csvProvider } from './csv/provider';
import { ofxProvider } from './ofx/provider';

const PROVIDERS: TransactionProvider[] = [csvProvider, ofxProvider];

export function getProvider(id: string): TransactionProvider | undefined {
  return PROVIDERS.find((p) => p.id === id);
}

export function listProviders(): TransactionProvider[] {
  return [...PROVIDERS];
}

export function fileProviders(): TransactionProvider[] {
  return PROVIDERS.filter((p) => p.capabilities.mode === 'file');
}

/** Every extension any file provider accepts, for the file input's accept list. */
export function acceptedFileTypes(): string[] {
  return [...new Set(fileProviders().flatMap((p) => p.capabilities.acceptsFileTypes ?? []))];
}
