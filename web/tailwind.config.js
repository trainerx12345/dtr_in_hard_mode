/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50:  '#eef4ff',
          100: '#dae6ff',
          500: '#3b6ef0',
          600: '#2a55c8',
          700: '#1f4099',
        },
      },
    },
  },
  plugins: [],
};
