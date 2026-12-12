// Finds ideas that describe the same task in different words. Local and
// deterministic (no model call): token overlap with light stemming, weighted
// so rare words count more than common ones. Good enough to say "this looks
// like #1012" and cheap enough to run on every read.
const STOP = new Set(('a an and are as at be by each every for from have i in into is it its my of on or our so that the their them then this to up we with you your ' +
  'do does did doing done get gets got make makes made take takes spend spends spent need needs have has had manually hand time times day week month daily weekly monthly ' +
  'all one two three few lot lots some same again still just also very really').split(' '))

const stem = word => {
  let w = word
  if (/ies$/.test(w)) w = w.replace(/ies$/, 'y')
  else if (/(?:ing|ed)$/.test(w)) w = w.replace(/(?:ing|ed)$/, '')
  else if (/[^s]s$/.test(w)) w = w.slice(0, -1)
  return w
}

export const tokens = text => [...new Set(String(text || '')
  .toLowerCase()
  .replace(/[^a-z0-9\s-]/g, ' ')
  .split(/[\s-]+/)
  .filter(w => w.length > 2 && !STOP.has(w))
  .map(stem)
  .filter(w => w.length > 2 && !STOP.has(w)))]

const textOf = idea => `${idea.title || ''} ${idea.description || ''}`

// Returns [{ ticket, score }] sorted by score, best first. `score` is 0..1.
export const similarIdeas = (subject, tickets, { limit = 3, threshold = 0.3, excludeId = null } = {}) => {
  const corpus = tickets.filter(t => t.id !== excludeId).map(t => ({ ticket: t, set: new Set(tokens(textOf(t))) }))
  const mine = tokens(typeof subject === 'string' ? subject : textOf(subject))
  // Inverse document frequency over this workspace's own ideas.
  const df = new Map()
  corpus.forEach(({ set }) => set.forEach(w => df.set(w, (df.get(w) || 0) + 1)))
  const weight = w => Math.log(1 + (corpus.length + 1) / ((df.get(w) || 0) + 1))
  const mineWeight = mine.reduce((acc, w) => acc + weight(w), 0)
  return corpus
    .map(({ ticket, set }) => {
      const shared = mine.filter(w => set.has(w))
      const theirs = [...set].reduce((acc, w) => acc + weight(w), 0)
      const overlap = shared.reduce((acc, w) => acc + weight(w), 0)
      const union = mineWeight + theirs - overlap
      return { ticket, score: union > 0 && shared.length >= 2 ? Math.round((overlap / union) * 100) / 100 : 0 }
    })
    .filter(x => x.score >= threshold)
    .sort((a, b) => b.score - a.score || b.ticket.id - a.ticket.id)
    .slice(0, limit)
}
