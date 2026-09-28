import type { Contract, Inquiry } from '@/types';
import { formatMiddleName } from '@/lib/clientFormat';
import { parseDateOnly } from '@/lib/dateFormat';
import { emptyInformant } from './RenewInformantFields';
import type { InformantRow } from './RenewInformantFields';

/** ContractForm format: "Last, First MI" → structured name parts (no invented data). */
export function parseFullName(fullName: string): Pick<InformantRow, 'last_name' | 'first_name' | 'middle_initial'> {
  const name = (fullName || '').trim();
  if (!name) return { last_name: '', first_name: '', middle_initial: '' };
  const comma = name.indexOf(',');
  if (comma === -1) return { last_name: '', first_name: name, middle_initial: '' };
  const last = name.slice(0, comma).trim();
  const rest = name.slice(comma + 1).trim();
  const miMatch = rest.match(/^(.+?)\s+([A-Za-z])\.?$/);
  if (miMatch) {
    return { last_name: last, first_name: miMatch[1].trim(), middle_initial: miMatch[2].toUpperCase() };
  }
  return { last_name: last, first_name: rest, middle_initial: '' };
}

/**
 * Best-effort address parse. Handles ContractForm "No, Street, Brgy. X, Town"
 * and imported "Barangay X, Town, Province". Ambiguous 2-part strings without a
 * Barangay/Brgy marker are left empty (original free-text is kept as fallback).
 */
export function parseAddress(address: string): Pick<InformantRow, 'address_no' | 'street' | 'municipality' | 'barangay'> {
  const addr = (address || '').trim();
  const empty = { address_no: '', street: '', municipality: '', barangay: '' };
  if (!addr) return empty;

  const brgyIdx = addr.search(/\bBrgy\.?\s+/i);
  if (brgyIdx !== -1) {
    const before = addr.slice(0, brgyIdx).replace(/,\s*$/, '').split(',').map((s) => s.trim()).filter(Boolean);
    const after = addr.slice(brgyIdx).replace(/^.*?\bBrgy\.?\s+/i, '').split(',').map((s) => s.trim()).filter(Boolean);
    let address_no = '';
    let street = '';
    if (before.length >= 2) {
      address_no = before[0];
      street = before.slice(1).join(', ');
    } else if (before.length === 1) {
      if (/^\d/.test(before[0])) address_no = before[0];
      else street = before[0];
    }
    const barangay = (after[0] || '').replace(/^Brgy\.?\s*/i, '');
    const municipality = after[1] || '';
    return { address_no, street, barangay, municipality };
  }

  const parts = addr.split(',').map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 3) {
    const barangay = parts[0].replace(/^(Barangay|Brgy\.?)\s+/i, '');
    return { address_no: '', street: '', barangay, municipality: parts[1] };
  }
  return empty;
}

/** ContractForm composition: "No, Street, Brgy. X, Town". */
export function composeAddress(row: InformantRow): string {
  return [
    row.address_no.trim(),
    row.street.trim(),
    row.barangay.trim() ? `Brgy. ${row.barangay.trim()}` : '',
    row.municipality.trim(),
  ].filter(Boolean).join(', ');
}

/** ContractForm composition: "Last, First M." (middle shown as initial only). */
export function composeFullName(row: InformantRow): string {
  const last = row.last_name.trim();
  const first = row.first_name.trim();
  const mi = formatMiddleName(row.middle_initial);
  if (!last && !first) return '';
  if (!last) return first;
  return mi ? `${last}, ${first} ${mi}` : `${last}, ${first}`;
}

/** Compact contact/email values into a non-empty list (always at least ['']). */
const toList = (...values: Array<string | null | undefined>): string[] => {
  const list = values
    .filter((v): v is string => typeof v === 'string' && v.trim() !== '')
    .map((v) => v.trim());
  return list.length > 0 ? list : [''];
};

export function fromInquiry(inq: Inquiry): InformantRow {
  return {
    last_name: inq.inquirer_last_name ?? '',
    first_name: inq.inquirer_first_name ?? '',
    middle_initial: inq.inquirer_middle_initial ?? '',
    gender: inq.inquirer_gender ?? '',
    contact_numbers: toList(inq.contact_number, ...(inq.additional_contact_numbers ?? [])),
    emails: toList(inq.email, ...(inq.additional_emails ?? [])),
    address_no: inq.informant_address_no ?? '',
    street: inq.informant_address_street ?? '',
    municipality: inq.informant_address_town ?? '',
    barangay: inq.informant_address_brgy ?? '',
  };
}

export function fromClient(contract: Contract): InformantRow {
  const client = contract.client;
  const name = client && client.first_name && client.last_name
    ? {
        last_name: client.last_name,
        first_name: client.first_name,
        middle_initial: client.middle_name?.trim() ?? '',
      }
    : parseFullName(client?.full_name ?? '');
  let addr = parseAddress(client?.address ?? '');
  if (!addr.address_no && !addr.street && !addr.barangay && !addr.municipality) {
    addr = {
      address_no: client?.address_no ?? '',
      street: client?.street ?? '',
      barangay: client?.barangay ?? '',
      municipality: client?.municipality ?? '',
    };
  }
  return {
    ...emptyInformant(),
    ...name,
    ...addr,
    contact_numbers: toList(client?.contact_number),
    emails: toList(client?.email),
  };
}

/**
 * Seed the Existing Client row for the renew modal. Prefills from the linked
 * inquiry (including additional contact/email entries) or the client row;
 * falls back to the client contact/email when the inquiry has none.
 */
export function seedClientRow(contract: Contract): InformantRow {
  const row = contract.inquiry ? fromInquiry(contract.inquiry) : fromClient(contract);
  const hasContact = row.contact_numbers.some((c) => c.trim() !== '');
  const hasEmail = row.emails.some((e) => e.trim() !== '');
  if (!hasContact && contract.client?.contact_number?.trim()) {
    row.contact_numbers = [contract.client.contact_number.trim()];
  }
  if (!hasEmail && contract.client?.email?.trim()) {
    row.emails = [contract.client.email.trim()];
  }
  return row;
}

/**
 * Build renew-payload keys for an edited Existing Client row. Only includes
 * keys whose values actually differ from the seed (name/address free-text and
 * the structured client row for inquiry updates). Contact/email multi-values
 * are always sent separately as client_contact_numbers / client_emails.
 */
export function clientEditPayload(
  client: InformantRow,
  seed: InformantRow,
  contacts: string[],
  emails: string[],
): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  const nameChanged = (['last_name', 'first_name', 'middle_initial'] as const)
    .some((k) => client[k] !== seed[k]);
  const addressChanged = (['address_no', 'street', 'municipality', 'barangay'] as const)
    .some((k) => client[k] !== seed[k]);
  const genderChanged = client.gender !== seed.gender;
  const contactsChanged = JSON.stringify(client.contact_numbers) !== JSON.stringify(seed.contact_numbers)
    || JSON.stringify(client.emails) !== JSON.stringify(seed.emails);
  if (nameChanged) {
    const composedName = composeFullName(client);
    if (composedName) payload.full_name = composedName;
  }
  if (addressChanged) {
    const composedAddress = composeAddress(client);
    if (composedAddress) payload.address = composedAddress;
  }
  if (nameChanged || addressChanged || genderChanged || contactsChanged) {
    payload.client = {
      last_name: client.last_name.trim() || null,
      first_name: client.first_name.trim() || null,
      middle_initial: client.middle_initial.trim() || null,
      gender: client.gender || null,
      contact_number: contacts[0] ?? null,
      email: emails[0] ?? null,
      address_no: client.address_no.trim() || null,
      street: client.street.trim() || null,
      municipality: client.municipality || null,
      barangay: client.barangay || null,
    };
  }
  return payload;
}

export const yearOf = (value: string): string => {
  if (!value) return '—';
  const parsed = parseDateOnly(value);
  if (!parsed) return '—';
  return parsed.toLocaleDateString('en-PH', { year: 'numeric' });
};
