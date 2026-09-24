import React from 'react';
import { Phone, Mail } from 'lucide-react';

const MAX_ENTRIES = 3;

interface RenewContactEmailFieldsProps {
  contacts: string[];
  emails: string[];
  onContactsChange: (next: string[]) => void;
  onEmailsChange: (next: string[]) => void;
}

/**
 * Multi-value Contact Phone / Email pair copied from the public Inquirer
 * Form: up to 3 entries each, emerald "+" to add, rose "x" to remove.
 * Phone input strips non-digits and caps at 11 digits.
 */
export default function RenewContactEmailFields({
  contacts,
  emails,
  onContactsChange,
  onEmailsChange,
}: RenewContactEmailFieldsProps) {
  const updateContact = (index: number, value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, 11);
    onContactsChange(contacts.map((c, i) => (i === index ? digits : c)));
  };
  const addContact = () => {
    if (contacts.length < MAX_ENTRIES) onContactsChange([...contacts, '']);
  };
  const removeContact = (index: number) => onContactsChange(contacts.filter((_, i) => i !== index));

  const updateEmail = (index: number, value: string) => onEmailsChange(emails.map((e, i) => (i === index ? value : e)));
  const addEmail = () => {
    if (emails.length < MAX_ENTRIES) onEmailsChange([...emails, '']);
  };
  const removeEmail = (index: number) => onEmailsChange(emails.filter((_, i) => i !== index));

  const inputCls = 'w-full bg-slate-50 border border-slate-300 rounded-xl pl-9 pr-16 py-2 text-xs text-slate-900 focus:outline-none focus:border-emerald-600';
  const labelCls = 'block text-xs font-semibold text-slate-700 mb-1';

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div>
        <label className={labelCls}>Contact Phone *</label>
        <div className="space-y-2">
          {contacts.map((num, index) => (
            <div className="relative" key={`contact-${index}`}>
              <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="tel"
                inputMode="numeric"
                maxLength={11}
                value={num}
                onChange={(e) => updateContact(index, e.target.value)}
                placeholder={index === 0 ? '09171234567' : 'Additional 11-digit number...'}
                className={inputCls}
              />
              {index !== contacts.length - 1 || contacts.length >= MAX_ENTRIES ? (
                <button
                  type="button"
                  onClick={() => removeContact(index)}
                  title="Remove this phone number"
                  className="absolute right-2 top-1.5 w-6 h-6 flex items-center justify-center rounded-full bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold cursor-pointer"
                >
                  ×
                </button>
              ) : (
                <button
                  type="button"
                  onClick={addContact}
                  title="Add another phone number"
                  className="absolute right-2 top-1.5 w-6 h-6 flex items-center justify-center rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold cursor-pointer"
                >
                  +
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      <div>
        <label className={labelCls}>Email (Optional)</label>
        <div className="space-y-2">
          {emails.map((em, index) => (
            <div className="relative" key={`email-${index}`}>
              <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="email"
                value={em}
                onChange={(e) => updateEmail(index, e.target.value)}
                placeholder={index === 0 ? 'you@example.com' : 'Additional email...'}
                className={inputCls}
              />
              {index !== emails.length - 1 || emails.length >= MAX_ENTRIES ? (
                <button
                  type="button"
                  onClick={() => removeEmail(index)}
                  title="Remove this email address"
                  className="absolute right-2 top-1.5 w-6 h-6 flex items-center justify-center rounded-full bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold cursor-pointer"
                >
                  ×
                </button>
              ) : (
                <button
                  type="button"
                  onClick={addEmail}
                  title="Add another email address"
                  className="absolute right-2 top-1.5 w-6 h-6 flex items-center justify-center rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold cursor-pointer"
                >
                  +
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
