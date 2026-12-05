/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        screen:    '#060607',
        header:    '#141414',
        replyBg:   '#0E0E0E',
        divider:   '#232325',
        secondary: '#8E8E93',
        greentext: '#A2BE5A',
        mention:   '#91B4D4',
        liveDot:   '#FF6B5E',
        platText:  '#0A0A0A',
      },
      fontFamily: {
        sans: ['Geist', '-apple-system', 'BlinkMacSystemFont', 'SF Pro Text', 'Segoe UI', 'system-ui', 'sans-serif'],
        mono: ['SF Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
    },
  },
  plugins: [],
}
