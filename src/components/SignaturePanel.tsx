import { TextInput } from '@/components/ui/Field';

/**
 * The typed-name signature block used by all three signatures of the DVIR flow
 * (driver report, mechanic certification, driver review). The attestation line
 * above the input is what turns a text box into a signature: the signer is
 * told exactly what their name will stand for before they type it.
 */
export function SignaturePanel({
  attestation,
  name,
  onChange,
  error,
  label = 'Sign with your full name',
}: {
  attestation: string;
  name: string;
  onChange: (name: string) => void;
  error?: string;
  label?: string;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface-2)] p-4">
      <p className="text-sm text-[var(--color-ink-2)]">{attestation}</p>
      <TextInput
        label={label}
        value={name}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Full name"
        autoComplete="name"
        error={error}
      />
    </div>
  );
}
