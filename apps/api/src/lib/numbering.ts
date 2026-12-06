import type { Tx } from './prisma.js';

/**
 * Allocates the next sequential number for a company and document kind,
 * e.g. DVIR-2026-0000128. The counter row is locked by the surrounding
 * transaction, so concurrent submissions cannot collide.
 */
export async function nextNumber(
  tx: Tx,
  companyId: string,
  kind: 'DVIR' | 'WO',
  year = new Date().getFullYear(),
): Promise<string> {
  const id = `${companyId}:${kind}:${year}`;
  const counter = await tx.counter.upsert({
    where: { id },
    create: { id, value: 1 },
    update: { value: { increment: 1 } },
  });
  return `${kind}-${year}-${String(counter.value).padStart(7, '0')}`;
}
