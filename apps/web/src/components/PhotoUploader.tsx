import { useState } from 'react';
import { Camera, X } from 'lucide-react';
import { SAMPLE_PHOTOS } from '../data/photos';
import { Modal } from './ui';

/**
 * Demo photo "uploader": picking a sample image simulates a camera upload.
 * In production this posts to AssetVault (/api/v1/assets).
 */
export function PhotoUploader({
  photo,
  onChange,
  label = 'Add Photo',
}: {
  photo: string | null | undefined;
  onChange: (photo: string | null) => void;
  label?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div>
      {photo ? (
        <div className="relative inline-block">
          <img
            src={photo}
            alt="Attached"
            className="h-28 w-40 rounded-xl border border-slate-200 object-cover"
          />
          <button
            onClick={() => onChange(null)}
            aria-label="Remove photo"
            className="absolute -right-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full bg-red-600 text-white shadow"
          >
            <X size={15} />
          </button>
        </div>
      ) : (
        <button
          onClick={() => setOpen(true)}
          className="flex h-28 w-40 flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 text-slate-500 hover:border-[var(--brand)] hover:text-[var(--brand)]"
        >
          <Camera size={26} />
          <span className="text-xs font-semibold">{label}</span>
        </button>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Add Photo (demo)">
        <p className="mb-3 text-sm text-slate-500">
          Select a sample image to simulate taking a photo.
        </p>
        <div className="grid grid-cols-2 gap-3">
          {SAMPLE_PHOTOS.map((p) => (
            <button
              key={p.id}
              onClick={() => {
                onChange(p.src);
                setOpen(false);
              }}
              className="overflow-hidden rounded-xl border border-slate-200 text-left hover:border-[var(--brand)]"
            >
              <img src={p.src} alt={p.label} className="h-24 w-full object-cover" />
              <div className="px-2 py-1.5 text-xs font-medium text-slate-600">{p.label}</div>
            </button>
          ))}
        </div>
      </Modal>
    </div>
  );
}
