import { db as defaultDb, type DvirDb } from './db';
import { seedId } from './seed';
import { addDays, todayIso } from '@/domain/dates';
import { finalizeInspection, buildTicket } from '@/domain/inspection';
import { certify } from '@/domain/tickets';
import type { Inspection, Ticket } from '@/domain/types';
import { newId, now } from '@/lib/id';

/**
 * Demo data behind a Settings button — a real fleet starts clean, but every
 * screen (dashboard, DVIR list, both ticket tabs, the review sign-off) should
 * be showable without ten minutes of manual entry.
 *
 * Built through the same domain factories as real submissions so the demo can
 * never drift into states the app cannot produce.
 */
export async function loadDemoData(database: DvirDb = defaultDb): Promise<void> {
  const at = now();
  const today = todayIso();
  const yesterday = addDays(today, -1);

  // 1. A clean pre-trip on tractor 101 yesterday morning.
  const clean = finalizeInspection(
    {
      vehicleId: seedId(101),
      trailerId: seedId(51),
      tripType: 'pre-trip',
      date: yesterday,
      time: '06:45',
      odometer: 182_400,
      location: 'Home terminal',
      defects: [],
    },
    { name: 'Dana Driver', signedAt: at - 90_000_000 },
    newId(),
    at - 90_000_000,
  );

  // 2. A post-trip on tractor 102 yesterday evening with two defects → open ticket.
  const defective = finalizeInspection(
    {
      vehicleId: seedId(102),
      tripType: 'post-trip',
      date: yesterday,
      time: '18:20',
      odometer: 415_950,
      location: 'Home terminal',
      defects: [
        { itemId: 'brakes-service', unit: 'vehicle', note: 'Pulls left under hard braking' },
        { itemId: 'lights-stop', unit: 'vehicle', note: 'Left stop lamp out' },
      ],
      remarks: 'Brakes got worse over the day.',
    },
    { name: 'Dana Driver', signedAt: at - 60_000_000 },
    newId(),
    at - 60_000_000,
  );
  const openTicket = buildTicket(defective, newId(), at - 60_000_000)!;
  const defectiveSealed: Inspection = { ...defective, ticketId: openTicket.id };

  // 3. Truck 210: defect reported yesterday, repaired and certified this
  //    morning — sitting in "awaiting driver review".
  const wiper = finalizeInspection(
    {
      vehicleId: seedId(210),
      tripType: 'pre-trip',
      date: yesterday,
      time: '07:10',
      odometer: 96_300,
      location: 'Home terminal',
      defects: [{ itemId: 'cab-windshield', unit: 'vehicle', note: 'Driver-side wiper shredded' }],
    },
    { name: 'Riley Driver', signedAt: at - 87_000_000 },
    newId(),
    at - 87_000_000,
  );
  let reviewTicket: Ticket = buildTicket(wiper, newId(), at - 87_000_000)!;
  reviewTicket = {
    ...reviewTicket,
    defects: reviewTicket.defects.map((d) => ({
      ...d,
      resolution: 'repaired' as const,
      mechanicNote: 'Fitted new wiper blades both sides',
    })),
  };
  reviewTicket = certify(reviewTicket, { name: 'Max Mechanic', signedAt: at - 7_200_000 }, at - 7_200_000);
  const wiperSealed: Inspection = { ...wiper, ticketId: reviewTicket.id };

  await database.transaction('rw', database.inspections, database.tickets, async () => {
    await database.inspections.bulkPut([clean, defectiveSealed, wiperSealed]);
    await database.tickets.bulkPut([openTicket, reviewTicket]);
  });
}
