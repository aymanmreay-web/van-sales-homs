/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#0b0f14',
        card: '#161d27',
        card2: '#1c2532',
        line: '#2a3544',
        ac: '#ffb300',
      },
    },
  },
  plugins: [],
};
