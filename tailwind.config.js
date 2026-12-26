/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./app/**/*.{js,jsx,ts,tsx}', './src/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        background: 'rgb(var(--color-background) / <alpha-value>)',
        surface: 'rgb(var(--color-surface) / <alpha-value>)',
        primary: 'rgb(var(--color-primary) / <alpha-value>)',
        metallic: {
          gold: 'rgb(var(--color-metallic-gold) / <alpha-value>)',
          silver: 'rgb(var(--color-metallic-silver) / <alpha-value>)',
          platinum: 'rgb(var(--color-metallic-platinum) / <alpha-value>)',
          bronze: 'rgb(var(--color-metallic-bronze) / <alpha-value>)',
        },
      },
    },
  },
  plugins: [],
};
