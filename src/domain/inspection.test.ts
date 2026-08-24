import { describe, expect, it } from 'vitest';
import {
  buildTicket,
  defectSummary,
  deriveCondition,
  finalizeInspection,
  validateDraft,
} from './inspection';
import { makeDefect, makeDraft, makeSignature, T0 } from '@/test/factories';

describe('validateDraft', () => {
  it('accepts a clean minimal draft', () => {
    expect(validateDraft(makeDraft(), 'Dana Driver')).toEqual([]);
  });

  it('requires a vehicle', () => {
    const errors = validateDraft(makeDraft({ vehicleId: '' }), 'Dana');
    expect(errors.map((e) => e.field)).toContain('vehicleId');
  });

  it('rejects an invalid date and an invalid time', () => {
    const errors = validateDraft(makeDraft({ date: '2026-02-30', time: '25:99' }), 'Dana');
    expect(errors.map((e) => e.field)).toEqual(expect.arrayContaining(['date', 'time']));
  });

  it('tolerates a blank time (optional field)', () => {
    expect(validateDraft(makeDraft({ time: '' }), 'Dana')).toEqual([]);
  });

  it('rejects a negative odometer', () => {
    const errors = validateDraft(makeDraft({ odometer: -5 }), 'Dana');
    expect(errors.map((e) => e.field)).toContain('odometer');
  });

  it('rejects a trailer defect when no trailer is attached', () => {
    const errors = validateDraft(
      makeDraft({ defects: [makeDefect({ itemId: 'brakes-trailer', unit: 'trailer' })] }),
      'Dana',
    );
    expect(errors.map((e) => e.field)).toContain('trailerId');
  });

  it('allows a trailer defect when a trailer is attached', () => {
    const draft = makeDraft({
      trailerId: 'trl-1',
      defects: [makeDefect({ itemId: 'brakes-trailer', unit: 'trailer' })],
    });
    expect(validateDraft(draft, 'Dana')).toEqual([]);
  });

  it('requires a note on "Other" defects', () => {
    const errors = validateDraft(
      makeDraft({ defects: [makeDefect({ itemId: 'other', note: '  ' })] }),
      'Dana',
    );
    expect(errors.map((e) => e.field)).toContain('defects');
  });

  it('requires a signature name', () => {
    const errors = validateDraft(makeDraft(), '   ');
    expect(errors.map((e) => e.field)).toContain('signature');
  });

  it('reports every problem at once', () => {
    const errors = validateDraft(makeDraft({ vehicleId: '', date: 'nope' }), '');
    expect(errors.length).toBe(3);
  });
});

describe('deriveCondition', () => {
  it('is satisfactory with no defects and defects otherwise', () => {
    expect(deriveCondition([])).toBe('satisfactory');
    expect(deriveCondition([makeDefect()])).toBe('defects');
  });
});

describe('finalizeInspection', () => {
  it('seals a clean draft as satisfactory', () => {
    const inspection = finalizeInspection(makeDraft(), makeSignature(), 'insp-1', T0);
    expect(inspection.condition).toBe('satisfactory');
    expect(inspection.defects).toEqual([]);
    expect(inspection.driverSignature.name).toBe('Dana Driver');
  });

  it('trims notes, remarks, location and the signature name', () => {
    const draft = makeDraft({
      location: '  Yard 4 ',
      remarks: ' left side  ',
      defects: [makeDefect({ note: ' pulls left ' })],
    });
    const inspection = finalizeInspection(draft, makeSignature({ name: ' Dana ' }), 'insp-1', T0);
    expect(inspection.location).toBe('Yard 4');
    expect(inspection.remarks).toBe('left side');
    expect(inspection.defects[0]!.note).toBe('pulls left');
    expect(inspection.driverSignature.name).toBe('Dana');
  });

  it('drops empty optional fields entirely', () => {
    const draft = makeDraft({ time: '', location: '', remarks: '', trailerId: undefined });
    const inspection = finalizeInspection(draft, makeSignature(), 'insp-1', T0);
    expect(inspection.time).toBeUndefined();
    expect(inspection.location).toBeUndefined();
    expect(inspection.remarks).toBeUndefined();
    expect(inspection.trailerId).toBeUndefined();
  });
});

describe('buildTicket', () => {
  it('returns null for a satisfactory inspection', () => {
    const inspection = finalizeInspection(makeDraft(), makeSignature(), 'insp-1', T0);
    expect(buildTicket(inspection, 'tkt-1', T0)).toBeNull();
  });

  it('opens a ticket copying the defects, notes included', () => {
    const draft = makeDraft({
      defects: [
        makeDefect({ note: 'pulls left' }),
        makeDefect({ itemId: 'lights-stop', note: 'left lamp out' }),
      ],
    });
    const inspection = finalizeInspection(draft, makeSignature(), 'insp-1', T0);
    const ticket = buildTicket(inspection, 'tkt-1', T0)!;

    expect(ticket.status).toBe('open');
    expect(ticket.inspectionId).toBe('insp-1');
    expect(ticket.vehicleId).toBe(inspection.vehicleId);
    expect(ticket.outOfService).toBe(false);
    expect(ticket.defects).toEqual(inspection.defects);
    // A copy, not a shared reference — annotating the ticket must not touch the report.
    expect(ticket.defects[0]).not.toBe(inspection.defects[0]);
  });
});

describe('defectSummary', () => {
  it('summarises none, few and many defects', () => {
    expect(defectSummary([])).toBe('No defects');
    expect(defectSummary([makeDefect()])).toBe('Service brakes');
    expect(
      defectSummary([
        makeDefect(),
        makeDefect({ itemId: 'lights-stop' }),
        makeDefect({ itemId: 'tires' }),
      ]),
    ).toBe('Service brakes, Stop lamps +1 more');
  });
});
