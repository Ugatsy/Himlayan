export function nextDuplicatePlotNumber(source: string, existing: Set<string>): string {
  const match = source.match(/^(.*?)(\d+)([A-Za-z][A-Za-z0-9]*)?$/);
  if (!match) {
    let copy = `${source}-copy`;
    while (existing.has(copy)) copy += '-copy';
    return copy;
  }
  const prefix = match[1];
  const section = match[3] ?? '';
  let number = Number(match[2]) + 1;
  while (existing.has(`${prefix}${number}${section}`)) number++;
  return `${prefix}${number}${section}`;
}
