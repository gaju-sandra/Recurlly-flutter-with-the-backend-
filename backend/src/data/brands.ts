// Popular subscription services for the "pick a brand" field in the app.
// Typing "net" suggests Netflix with its color and category already filled in.
// `domain` lets the app show a logo (for example from the brand's own favicon).
// Prices are left out on purpose: they change too often and differ by country.

export interface Brand {
  name: string;
  category: string;
  color: string;
  domain: string;
}

export const BRANDS: Brand[] = [
  { name: 'Netflix', category: 'Entertainment', color: '#e50914', domain: 'netflix.com' },
  { name: 'YouTube Premium', category: 'Entertainment', color: '#ff0000', domain: 'youtube.com' },
  { name: 'Disney+', category: 'Entertainment', color: '#113ccf', domain: 'disneyplus.com' },
  { name: 'Prime Video', category: 'Entertainment', color: '#00a8e1', domain: 'primevideo.com' },
  { name: 'Max', category: 'Entertainment', color: '#002be7', domain: 'max.com' },
  { name: 'Apple TV+', category: 'Entertainment', color: '#000000', domain: 'tv.apple.com' },
  { name: 'Showmax', category: 'Entertainment', color: '#e6007e', domain: 'showmax.com' },
  { name: 'Spotify', category: 'Music', color: '#1db954', domain: 'spotify.com' },
  { name: 'Apple Music', category: 'Music', color: '#fa243c', domain: 'music.apple.com' },
  { name: 'YouTube Music', category: 'Music', color: '#ff0000', domain: 'music.youtube.com' },
  { name: 'Deezer', category: 'Music', color: '#a238ff', domain: 'deezer.com' },
  { name: 'Audiomack', category: 'Music', color: '#ffa200', domain: 'audiomack.com' },
  { name: 'ChatGPT Plus', category: 'AI Tools', color: '#10a37f', domain: 'chatgpt.com' },
  { name: 'Claude Pro', category: 'AI Tools', color: '#d97757', domain: 'claude.ai' },
  { name: 'Gemini Advanced', category: 'AI Tools', color: '#4285f4', domain: 'gemini.google.com' },
  { name: 'Midjourney', category: 'AI Tools', color: '#000000', domain: 'midjourney.com' },
  { name: 'Perplexity Pro', category: 'AI Tools', color: '#20808d', domain: 'perplexity.ai' },
  { name: 'GitHub', category: 'Developer Tools', color: '#181717', domain: 'github.com' },
  { name: 'GitHub Copilot', category: 'Developer Tools', color: '#6e40c9', domain: 'github.com' },
  { name: 'Vercel', category: 'Developer Tools', color: '#000000', domain: 'vercel.com' },
  { name: 'JetBrains', category: 'Developer Tools', color: '#000000', domain: 'jetbrains.com' },
  { name: 'Figma', category: 'Design', color: '#a259ff', domain: 'figma.com' },
  { name: 'Canva Pro', category: 'Design', color: '#00c4cc', domain: 'canva.com' },
  { name: 'Adobe Creative Cloud', category: 'Design', color: '#da1f26', domain: 'adobe.com' },
  { name: 'Notion', category: 'Productivity', color: '#000000', domain: 'notion.so' },
  { name: 'Microsoft 365', category: 'Productivity', color: '#d83b01', domain: 'microsoft.com' },
  { name: 'Google One', category: 'Cloud Storage', color: '#4285f4', domain: 'one.google.com' },
  { name: 'iCloud+', category: 'Cloud Storage', color: '#3693f3', domain: 'icloud.com' },
  { name: 'Dropbox', category: 'Cloud Storage', color: '#0061ff', domain: 'dropbox.com' },
  { name: 'Duolingo Super', category: 'Education', color: '#58cc02', domain: 'duolingo.com' },
  { name: 'Coursera Plus', category: 'Education', color: '#0056d2', domain: 'coursera.org' },
  { name: 'Medium', category: 'News', color: '#000000', domain: 'medium.com' },
  { name: 'Strava', category: 'Fitness', color: '#fc4c02', domain: 'strava.com' },
  { name: 'Amazon Prime', category: 'Shopping', color: '#ff9900', domain: 'amazon.com' },
];
