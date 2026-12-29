import React, { useEffect, useState } from 'react';

interface NumericInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> {
  value: number;
  onCommit: (next: number) => void;
  min?: number;
  max?: number;
}

/**
 * Numeric input that allows temporarily clearing or typing partial values without
 * snapping back to a fallback value mid-edit. Commits valid numbers immediately
 * and clamps/restores cleanly on blur.
 */
export const NumericInput: React.FC<NumericInputProps> = ({
  value,
  onCommit,
  min,
  max,
  onBlur,
  ...rest
}) => {
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setDraft(String(value));
  }, [value, focused]);

  return (
    <input
      {...rest}
      type="number"
      min={min}
      max={max}
      value={draft}
      onFocus={(e) => {
        setFocused(true);
        rest.onFocus?.(e);
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        if (raw.trim() === '') return;
        const parsed = Number(raw);
        if (!Number.isFinite(parsed)) return;
        if (min !== undefined && parsed < min) return;
        if (max !== undefined && parsed > max) return;
        onCommit(parsed);
      }}
      onBlur={(e) => {
        setFocused(false);
        const parsed = Number(draft);
        if (draft.trim() === '' || !Number.isFinite(parsed)) {
          setDraft(String(value));
        } else {
          const clamped =
            min !== undefined && parsed < min
              ? min
              : max !== undefined && parsed > max
                ? max
                : parsed;
          setDraft(String(clamped));
          if (clamped !== value) onCommit(clamped);
        }
        onBlur?.(e);
      }}
    />
  );
};
