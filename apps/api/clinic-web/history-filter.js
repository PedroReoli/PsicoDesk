// Keep terms and searchable text in memory in the current authorized view.
const normalize = (value) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
export function historyEntry({ createdAt, authorName, body, amendmentOf, id }) {
  const date = new Date(createdAt);
  const day = Number.isFinite(date.getTime())
    ? [
        String(date.getFullYear()).padStart(4, '0'),
        String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0'),
      ].join('-')
    : '';
  const author = normalize(authorName ?? '');
  return {
    day,
    author,
    kind: amendmentOf ? 'amendment' : 'original',
    text: normalize(
      [
        author,
        body,
        day,
        day.split('-').reverse().join('/'),
        id,
        amendmentOf ? 'Adendo' : '',
        amendmentOf,
      ].join(' '),
    ),
  };
}
export function historyFilter({ query = '', author = '', from = '', to = '', kind = '' }) {
  const term = normalize(query.trim());
  const name = normalize(author.trim());
  const invalid = Boolean(from && to && from > to);
  return {
    invalid,
    active: Boolean(term || name || from || to || kind),
    matches: (entry) =>
      !invalid &&
      (!kind || entry.kind === kind) &&
      (!from || entry.day >= from) &&
      (!to || Boolean(entry.day && entry.day <= to)) &&
      entry.author.includes(name) &&
      entry.text.includes(term),
  };
}
