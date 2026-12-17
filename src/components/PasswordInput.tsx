import { useState, type InputHTMLAttributes } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { MAX_PASSWORD_BYTES, MIN_PASSWORD_LENGTH } from '../lib/passwordSecurity';

type PasswordInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  /** Show live guidance when the user is creating or changing a password. */
  showStrength?: boolean;
};

export default function PasswordInput({
  showStrength = false,
  className = '',
  value,
  ...inputProps
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  const password = typeof value === 'string' ? value : '';
  const byteLength = new TextEncoder().encode(password).byteLength;
  const rules = [
    { label: `At least ${MIN_PASSWORD_LENGTH} characters`, passed: password.length >= MIN_PASSWORD_LENGTH },
    { label: 'One uppercase letter (A–Z)', passed: /[A-Z]/.test(password) },
    { label: 'One lowercase letter (a–z)', passed: /[a-z]/.test(password) },
    { label: 'One number (0–9)', passed: /[0-9]/.test(password) },
    { label: 'One symbol (for example, ! or #)', passed: /[^A-Za-z0-9]/.test(password) },
    { label: `No more than ${MAX_PASSWORD_BYTES} UTF-8 bytes`, passed: byteLength <= MAX_PASSWORD_BYTES },
  ];
  const passedCount = rules.filter((rule) => rule.passed).length;
  const strength = !password
    ? { label: 'Enter a password', width: '0%', color: 'bg-slate-200', text: 'text-slate-500' }
    : byteLength > MAX_PASSWORD_BYTES
      ? { label: 'Too long', width: '100%', color: 'bg-rose-500', text: 'text-rose-700' }
      : password.length < MIN_PASSWORD_LENGTH || !rules.slice(1, 5).every((rule) => rule.passed)
        ? { label: 'Weak', width: '25%', color: 'bg-rose-500', text: 'text-rose-700' }
        : passedCount < rules.length
          ? { label: 'Good', width: '75%', color: 'bg-amber-500', text: 'text-amber-700' }
          : { label: 'Strong', width: '100%', color: 'bg-emerald-500', text: 'text-emerald-700' };

  return (
    <div className="w-full">
      <div className="relative w-full">
        <input
          {...inputProps}
          value={value}
          type={visible ? 'text' : 'password'}
          className={`${className} pr-12`.trim()}
        />
        <button
          type="button"
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          className="absolute inset-y-0 right-0 flex min-h-[44px] w-11 items-center justify-center rounded-r-xl text-slate-500 transition-colors hover:text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
        >
          {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>
      </div>
      {showStrength && password.length > 0 && (
        <div className="mt-2 space-y-2" aria-live="polite">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-600">Password strength</span>
            <span className={`font-semibold ${strength.text}`}>{strength.label}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
            <div className={`h-full rounded-full transition-all duration-200 ${strength.color}`} style={{ width: strength.width }} />
          </div>
          <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2">
            {rules.map((rule) => (
              <li key={rule.label} className={`flex items-start gap-1.5 text-xs ${rule.passed ? 'text-emerald-700' : 'text-slate-500'}`}>
                <span aria-hidden="true" className="mt-px">{rule.passed ? '✓' : '○'}</span>
                <span>{rule.label}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
