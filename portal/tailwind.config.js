/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./src/**/*.{html,ts}'],
  theme: {
    extend: {
      fontFamily: {
        // Body, forms and every table cell. Inter is the better face below
        // ~14px and carries real tabular numerals, which a ledger needs.
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont',
               'Segoe UI', 'Roboto', 'Helvetica Neue', 'Arial', 'sans-serif'],
        // Page titles, section headings and headline figures only. Used
        // sparingly and at weight, which is where its character shows.
        display: ['Instrument Sans', 'Inter', 'system-ui', 'Segoe UI',
                  'Helvetica Neue', 'Arial', 'sans-serif'],
      },
      colors: {
        // Brand blue — consistent across all components
        primary: {
          50:  '#f2f5ff',
          100: '#eaefff',   // the reference's tinted panel fill
          200: '#dbe4ff',
          300: '#b4c5ff',
          400: '#7d99ff',
          500: '#4a6dff',
          600: '#2952ff',   // the accent itself
          700: '#1e42d6',   // its hover state
          800: '#1b36a8',
          900: '#1c3184',
          950: '#101c3d',   // the navy ink
        },
        // Blue-tinted neutrals. Everything that used to be slate-* for
        // text or chrome reads warmer against the accent through these.
        ink: {
          50:  '#f8fafd',
          100: '#f4f6fb',
          200: '#e8ecf6',
          300: '#d5dcec',
          400: '#8b96b3',   // muted label text
          500: '#6b7794',
          600: '#3f4a66',   // secondary body text
          700: '#22315e',
          800: '#182444',
          900: '#101c3d',   // primary heading text
          950: '#0a1229',
        },
      },
      borderRadius: {
        '2xl': '1rem',      // 16px — the card radius
        '3xl': '1.25rem',
      },
      boxShadow: {
        // Tinted with the navy rather than black. A black shadow over a
        // blue-tinted ground reads as grime; a navy one reads as depth.
        'card':     '0 1px 2px 0 rgb(16 28 61 / .04), 0 4px 12px -6px rgb(16 28 61 / .08)',
        'card-md':  '0 4px 16px -4px rgb(16 28 61 / .10), 0 2px 6px -2px rgb(16 28 61 / .06)',
        'lift':     '0 12px 32px -12px rgb(16 28 61 / .18), 0 4px 10px -4px rgb(16 28 61 / .08)',
        'nav':      '0 4px 24px -8px rgb(16 28 61 / .16), 0 1px 2px 0 rgb(16 28 61 / .04)',
        'brand':    '0 6px 20px -6px rgb(41 82 255 / .45)',
        'brand-sm': '0 2px 8px -2px rgb(41 82 255 / .30)',
      },
      animation: {
        'fade-in-up':   'fadeInUp .35s cubic-bezier(.16,1,.3,1) both',
        'fade-in':      'fadeIn .25s ease both',
        'slide-right':  'slideInRight .3s cubic-bezier(.16,1,.3,1) both',
        'scale-in':     'scaleIn .25s cubic-bezier(.16,1,.3,1) both',
        'shimmer':      'shimmer 1.4s infinite linear',
        'pulse-ring':   'pulseRing 2s cubic-bezier(.455,.03,.515,.955) infinite',
      },
      keyframes: {
        fadeInUp:     { from: { opacity: '0', transform: 'translateY(12px)' }, to: { opacity: '1', transform: 'translateY(0)' } },
        fadeIn:       { from: { opacity: '0' }, to: { opacity: '1' } },
        slideInRight: { from: { opacity: '0', transform: 'translateX(16px)' }, to: { opacity: '1', transform: 'translateX(0)' } },
        scaleIn:      { from: { opacity: '0', transform: 'scale(.96)' },       to: { opacity: '1', transform: 'scale(1)' } },
        shimmer:      { from: { backgroundPosition: '-400px 0' }, to: { backgroundPosition: '400px 0' } },
        pulseRing:    {
          '0%':   { boxShadow: '0 0 0 0   rgb(37 99 235 / .4)' },
          '70%':  { boxShadow: '0 0 0 8px rgb(37 99 235 / 0)'  },
          '100%': { boxShadow: '0 0 0 0   rgb(37 99 235 / 0)'  },
        },
      },
      transitionTimingFunction: {
        spring: 'cubic-bezier(.16,1,.3,1)',
      },
    },
  },
  plugins: [],
};
