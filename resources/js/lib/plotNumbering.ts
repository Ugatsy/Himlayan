export function nextDuplicatePlotNumber(source: string, existing: Set<string>): string {
  const pattern = /^(.*?)(\d+)([A-Za-z][A-Za-z0-9]*)?$/;
  const match = source.match(pattern);
  if (!match) {
    let copy = `${source}-copy`;
    while (existing.has(copy)) copy += '-copy';
    return copy;
  }
  const prefix = match[1];
  const section = match[3] ?? '';
  // Apartment sections share a structure number, even when their first labels differ.
  const occupiedStructures = new Set([...existing].flatMap((value) => {
    const parsed = value.match(pattern);
    return parsed && parsed[1].toUpperCase() === prefix.toUpperCase() ? [Number(parsed[2])] : [];
  }));
  let number = Number(match[2]) + 1;
  while (section ? occupiedStructures.has(number) : existing.has(`${prefix}${number}`)) number++;
  return `${prefix}${number}${section}`;
}
