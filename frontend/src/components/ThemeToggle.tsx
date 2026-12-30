import { Moon, Sun } from 'lucide-react';

export type Theme = 'dark' | 'light';

export function ThemeToggle({
  theme,
  onChange,
  variant = 'segmented',
}: {
  theme: Theme;
  onChange: (next: Theme) => void;
  variant?: 'segmented' | 'icon';
}) {
  if (variant === 'icon') {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    return (
      <button
        type="button"
        onClick={() => onChange(next)}
        title={`Switch to ${next} theme`}
        aria-label={`Switch to ${next} theme`}
        className="w-8 h-8 rounded-lg flex items-center justify-center bg-slate-950 border border-slate-800 text-slate-300 hover:text-white hover:border-slate-700 transition-colors"
      >
        {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
      </button>
    );
  }

  return (
    <div
      className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-950 border border-slate-800"
      role="group"
      aria-label="Theme switcher"
    >
      <button
        type="button"
        onClick={() => onChange('dark')}
        className={`flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
          theme === 'dark'
            ? 'bg-slate-900 text-indigo-300 border border-slate-700'
            : 'text-slate-400 hover:text-white border border-transparent'
        }`}
      >
        <Moon className="w-3.5 h-3.5" />
        Dark
      </button>
      <button
        type="button"
        onClick={() => onChange('light')}
        className={`flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
          theme === 'light'
            ? 'bg-slate-900 text-indigo-300 border border-slate-700 shadow-sm'
            : 'text-slate-400 hover:text-white border border-transparent'
        }`}
      >
        <Sun className="w-3.5 h-3.5" />
        Light
      </button>
    </div>
  );
}