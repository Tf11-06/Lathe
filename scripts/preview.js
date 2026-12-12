// Runs a second copy of Lathe on its own port and data file, so a preview
// (or a design review) never touches the data behind `npm start`.
process.env.PORT = process.env.PREVIEW_PORT || '3217'
process.env.DATA_FILE = 'data/preview.json'
await import('../server/index.js')
