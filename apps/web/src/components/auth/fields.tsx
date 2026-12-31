import { tx } from '@/i18n'
import { forwardRef, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import { AlertTriangle, Check, Eye, EyeOff } from 'lucide-react'
import { cn } from '@/lib/utils'

/** A labelled input with an icon, used on the sign-in and sign-up forms. */
export const Field = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { label: string; icon?: ReactNode; hint?: ReactNode; trailing?: ReactNode }>(
  ({ label, icon, hint, trailing, className, id, ...props }, ref) => {
    const fid = id ?? `f-${label.toLowerCase().replace(/\W+/g, '-')}`
    return (
      <div className="space-y-1.5">
        <label htmlFor={fid} className="block text-sm font-medium text-gray-800">{label}</label>
        <div className="group relative">
          {icon && <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 transition-colors group-focus-within:text-primary [&_svg]:h-4 [&_svg]:w-4">{icon}</span>}
          <input ref={ref} id={fid} {...props}
            className={cn('h-11 w-full rounded-xl border border-input bg-white text-[15px] text-gray-900 shadow-soft outline-none transition-all placeholder:text-gray-400 hover:border-gray-300 focus:border-primary focus:ring-4 focus:ring-primary/15',
              icon ? 'pl-10' : 'pl-3.5', trailing ? 'pr-11' : 'pr-3.5', className)} />
          {trailing && <span className="absolute right-1.5 top-1/2 -translate-y-1/2">{trailing}</span>}
        </div>
        {hint}
      </div>
    )
  })
Field.displayName = 'Field'

/** Password with show/hide and a Caps Lock warning. */
export const PasswordField = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { label?: string; icon?: ReactNode; hint?: ReactNode }>(
  ({ label = tx('account:password'), icon, hint, onKeyUp, ...props }, ref) => {
    const [show, setShow] = useState(false)
    const [caps, setCaps] = useState(false)
    return (
      <Field ref={ref} label={label} icon={icon} type={show ? 'text' : 'password'} {...props}
        onKeyUp={(e) => { setCaps(e.getModifierState?.('CapsLock') ?? false); onKeyUp?.(e) }}
        trailing={
          <button type="button" tabIndex={-1} onClick={() => setShow((s) => !s)} aria-label={show ? tx('account:hidePassword') : tx('account:showPassword')} title={show ? tx('account:hidePassword') : tx('account:showPassword')}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-700">
            {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        }
        hint={<>{caps && <p className="flex items-center gap-1.5 text-xs text-amber-700 animate-pop-in"><AlertTriangle className="h-3.5 w-3.5" />{tx('account:capsLockIsOn')}</p>}{hint}</>} />
    )
  })
PasswordField.displayName = 'PasswordField'

const RULES = [
  { label: tx('account:n10Characters'), ok: (p: string) => p.length >= 10 },
  { label: tx('account:upperAndLowerCase'), ok: (p: string) => /[a-z]/.test(p) && /[A-Z]/.test(p) },
  { label: tx('account:aNumberOrSymbol'), ok: (p: string) => /[\d\W_]/.test(p) },
]

/** How strong a new password is. Only 10+ characters is required; the rest is advice. */
export function PasswordStrength({ password }: { password: string }) {
  const passed = RULES.filter((r) => r.ok(password)).length + (password.length >= 16 ? 1 : 0)
  const levels = [tx('account:tooShort'), tx('account:weak'), tx('account:good'), tx('account:strong'), tx('account:excellent')]
  const colours = ['bg-red-400', 'bg-amber-400', 'bg-yellow-400', 'bg-emerald-500', 'bg-emerald-500']
  const level = password.length < 10 ? 0 : Math.max(1, passed)
  if (!password) return null
  return (
    <div className="space-y-2 pt-1 animate-pop-in" aria-live="polite">
      <div className="flex items-center gap-2">
        <div className="flex flex-1 gap-1">{[1, 2, 3, 4].map((n) => <span key={n} className={cn('h-1.5 flex-1 rounded-full transition-colors duration-300', level >= n ? colours[level] : 'bg-gray-200')} />)}</div>
        <span className="w-16 text-right text-xs font-medium text-gray-600">{levels[level]}</span>
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {RULES.map((r) => {
          const ok = r.ok(password)
          return <li key={r.label} className={cn('flex items-center gap-1 text-xs transition-colors', ok ? 'text-emerald-700' : 'text-gray-500')}><Check className={cn('h-3 w-3', !ok && 'opacity-30')} />{r.label}</li>
        })}
      </ul>
    </div>
  )
}
