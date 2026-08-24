import { useState } from 'react';
import { Truck } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Select, TextInput } from '@/components/ui/Field';
import { Sheet } from '@/components/ui/Sheet';
import { Card, EmptyState } from '@/components/ui/misc';
import { VehicleStatusPill } from '@/components/StatusPill';
import { useFleetSummary, useVehicles } from '@/hooks/useAppData';
import { useUiStore } from '@/stores/uiStore';
import * as vehiclesRepo from '@/db/repositories/vehicles';
import { vehicleLabel } from '@/domain/fleet';
import type { Vehicle, VehicleKind } from '@/domain/types';

interface FormState {
  unitNumber: string;
  kind: VehicleKind;
  plate: string;
  make: string;
  model: string;
  year: string;
  odometer: string;
}

const EMPTY: FormState = {
  unitNumber: '',
  kind: 'tractor',
  plate: '',
  make: '',
  model: '',
  year: '',
  odometer: '',
};

export default function VehiclesPage() {
  const vehicles = useVehicles();
  const summary = useFleetSummary();
  const toast = useUiStore((s) => s.toast);

  const [editing, setEditing] = useState<Vehicle | 'new' | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY);

  if (!vehicles || !summary) return null;
  const statusById = new Map(summary.statuses.map((s) => [s.vehicle.id, s.status]));
  const active = vehicles.filter((v) => !v.archived);
  const archived = vehicles.filter((v) => v.archived);

  const openNew = () => {
    setForm(EMPTY);
    setEditing('new');
  };

  const openEdit = (vehicle: Vehicle) => {
    setForm({
      unitNumber: vehicle.unitNumber,
      kind: vehicle.kind,
      plate: vehicle.plate ?? '',
      make: vehicle.make ?? '',
      model: vehicle.model ?? '',
      year: vehicle.year ? String(vehicle.year) : '',
      odometer: vehicle.odometer ? String(vehicle.odometer) : '',
    });
    setEditing(vehicle);
  };

  const save = async () => {
    if (!form.unitNumber.trim()) {
      toast('Every unit needs a number.', 'error');
      return;
    }
    const input = {
      unitNumber: form.unitNumber,
      kind: form.kind,
      plate: form.plate,
      make: form.make,
      model: form.model,
      year: form.year ? Number(form.year) : undefined,
      odometer: form.odometer ? Number(form.odometer) : undefined,
    };
    try {
      if (editing === 'new') {
        await vehiclesRepo.create(input);
        toast('Vehicle added.', 'success');
      } else if (editing) {
        await vehiclesRepo.update(editing.id, input);
        toast('Vehicle updated.', 'success');
      }
      setEditing(null);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not save the vehicle.', 'error');
    }
  };

  const archive = async (vehicle: Vehicle, flag: boolean) => {
    await vehiclesRepo.setArchived(vehicle.id, flag);
    toast(flag ? `${vehicleLabel(vehicle)} archived.` : `${vehicleLabel(vehicle)} restored.`, 'info');
    setEditing(null);
  };

  return (
    <div className="flex flex-col gap-4">
      <header className="flex items-center justify-between px-1">
        <div>
          <h1 className="text-xl font-bold">Vehicles</h1>
          <p className="text-sm text-[var(--color-ink-2)]">Tractors, trucks and trailers</p>
        </div>
        <Button size="sm" onClick={openNew}>
          Add vehicle
        </Button>
      </header>

      {active.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Truck size={28} aria-hidden />}
            title="No vehicles"
            body="Add your first truck to start inspecting."
            action={<Button onClick={openNew}>Add a vehicle</Button>}
          />
        </Card>
      ) : (
        <Card className="divide-y divide-[var(--color-line)] p-0">
          {active.map((vehicle) => (
            <button
              key={vehicle.id}
              type="button"
              onClick={() => openEdit(vehicle)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left active:bg-[var(--color-surface-2)]"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{vehicleLabel(vehicle)}</p>
                <p className="truncate text-xs text-[var(--color-ink-3)]">
                  {[vehicle.year, vehicle.make, vehicle.model].filter(Boolean).join(' ') || '—'}
                  {vehicle.plate ? ` · ${vehicle.plate}` : ''}
                  {vehicle.odometer ? ` · ${vehicle.odometer.toLocaleString()} mi` : ''}
                </p>
              </div>
              <VehicleStatusPill status={statusById.get(vehicle.id) ?? 'ok'} />
            </button>
          ))}
        </Card>
      )}

      {archived.length > 0 && (
        <details className="px-1 text-sm text-[var(--color-ink-2)]">
          <summary className="cursor-pointer py-1">Archived ({archived.length})</summary>
          <Card className="mt-2 divide-y divide-[var(--color-line)] p-0">
            {archived.map((vehicle) => (
              <div key={vehicle.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <p className="truncate text-sm">{vehicleLabel(vehicle)}</p>
                <Button size="sm" variant="secondary" onClick={() => archive(vehicle, false)}>
                  Restore
                </Button>
              </div>
            ))}
          </Card>
        </details>
      )}

      <Sheet
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Add vehicle' : 'Edit vehicle'}
        footer={
          <div className="flex gap-2">
            {editing !== null && editing !== 'new' && (
              <Button variant="secondary" onClick={() => archive(editing, true)}>
                Archive
              </Button>
            )}
            <Button className="grow" onClick={save}>
              Save
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <TextInput
              label="Unit number"
              placeholder="101"
              value={form.unitNumber}
              onChange={(e) => setForm({ ...form, unitNumber: e.target.value })}
            />
            <Select
              label="Type"
              value={form.kind}
              onChange={(e) => setForm({ ...form, kind: e.target.value as VehicleKind })}
            >
              <option value="tractor">Tractor</option>
              <option value="straight-truck">Straight truck</option>
              <option value="trailer">Trailer</option>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <TextInput
              label="Make"
              placeholder="Freightliner"
              value={form.make}
              onChange={(e) => setForm({ ...form, make: e.target.value })}
            />
            <TextInput
              label="Model"
              placeholder="Cascadia"
              value={form.model}
              onChange={(e) => setForm({ ...form, model: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <TextInput
              label="Year"
              type="number"
              inputMode="numeric"
              placeholder="2022"
              value={form.year}
              onChange={(e) => setForm({ ...form, year: e.target.value })}
            />
            <TextInput
              label="Plate"
              placeholder="TRK-0101"
              value={form.plate}
              onChange={(e) => setForm({ ...form, plate: e.target.value })}
            />
          </div>
          {form.kind !== 'trailer' && (
            <TextInput
              label="Odometer (miles)"
              type="number"
              inputMode="numeric"
              value={form.odometer}
              onChange={(e) => setForm({ ...form, odometer: e.target.value })}
            />
          )}
        </div>
      </Sheet>
    </div>
  );
}
