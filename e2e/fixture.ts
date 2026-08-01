/**
 * Emits a realistic NFCU-shaped CSV ending at the current month, so the smoke
 * run exercises live data on every screen rather than a stale window.
 */
import { generateStream, toCsvCheckingA } from '../src/test/fixtures/generate';
const now = new Date();
const total = now.getFullYear() * 12 + now.getMonth();
const startIdx = total - 13;
process.stdout.write(
  toCsvCheckingA(
    generateStream(20260401, {
      startYear: Math.floor(startIdx / 12),
      startMonth: (startIdx % 12) + 1,
      months: 14,
    }),
  ),
);
