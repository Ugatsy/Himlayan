import React, { useState } from 'react';
import { X, Search, CheckCircle2, FileText, User } from 'lucide-react';
import { router } from '@inertiajs/react';
import type { Inquiry } from '@/types';

interface CreateContractModalProps {
  inquiries: Inquiry[];
  onClose: () => void;
  onCreated: () => void;
}

export default function CreateContractModal({ inquiries, onClose, onCreated }: CreateContractModalProps) {
  const [mode, setMode] = useState<'choose' | 'inquiry'>('choose');
  const [inquirySearch, setInquirySearch] = useState('');
  const [selectedInquiry, setSelectedInquiry] = useState<Inquiry | null>(null);

  const filteredInquiries = inquiries.filter((inq) => {
    if (!inquirySearch.trim()) return true;
    const q = inquirySearch.toLowerCase();
    const name = inq.full_name || [inq.inquirer_last_name, inq.inquirer_first_name].filter(Boolean).join(', ') || '';
    const deceased = [inq.deceased_last_name, inq.deceased_first_name].filter(Boolean).join(', ');
    return name.toLowerCase().includes(q) || deceased.toLowerCase().includes(q) || (inq.contact_number || '').includes(q);
  });

  const handleWalkIn = () => {
    router.visit('/cemetery-admin/contracts/create');
  };

  const handleFromInquiry = () => {
    if (selectedInquiry) {
      router.visit(`/cemetery-admin/contracts/create?inquiry_id=${selectedInquiry.id}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-md max-w-lg w-full shadow-2xl relative overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-1.5 bg-primary" />
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-widest text-primary">New Contract</span>
            <h3 className="text-base font-display italic font-bold text-foreground">Create Contract</h3>
          </div>
          <button onClick={onClose} className="p-1.5 hover:bg-muted rounded-md">
            <X className="w-4 h-4 text-muted-fg" />
          </button>
        </div>

        <div className="p-6">
          {mode === 'choose' && (
            <div className="space-y-3">
              <p className="text-xs text-muted-fg font-medium mb-4">How would you like to create this contract?</p>

              <button
                onClick={handleWalkIn}
                className="w-full p-4 bg-muted hover:bg-success/10 border border-border hover:border-success/30 rounded-md text-left cursor-pointer group"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-md bg-primary/10 group-hover:bg-primary/20 flex items-center justify-center text-primary ">
                    <User className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-foreground">Walk-in</div>
                    <div className="text-[11px] text-muted-fg font-medium">Create a new contract from scratch</div>
                  </div>
                </div>
              </button>

              <button
                onClick={() => setMode('inquiry')}
                className="w-full p-4 bg-muted hover:bg-primary/10 border border-border hover:border-primary/40 rounded-md text-left cursor-pointer group"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-md bg-primary/10 group-hover:bg-primary/20 flex items-center justify-center text-primary ">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-foreground">From Inquiry</div>
                    <div className="text-[11px] text-muted-fg font-medium">Use an existing inquiry to pre-fill the contract</div>
                  </div>
                </div>
              </button>
            </div>
          )}

          {mode === 'inquiry' && (
            <div className="space-y-4">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-fg" />
                <input
                  type="text"
                  value={inquirySearch}
                  onChange={(e) => setInquirySearch(e.target.value)}
                  placeholder="Search by name, deceased, or contact..."
                  className="w-full pl-9 pr-4 py-2.5 bg-muted border border-border rounded-md text-xs focus:outline-none focus:border-primary"
                  autoFocus
                />
              </div>

              <div className="max-h-[320px] overflow-y-auto space-y-2">
                {filteredInquiries.length === 0 ? (
                  <div className="text-center py-8 text-xs text-muted-fg">
                    <FileText className="w-8 h-8 text-muted-fg/40 mx-auto mb-2" />
                    <p>No inquiries found.</p>
                  </div>
                ) : (
                  filteredInquiries.map((inq) => {
                    const name = inq.full_name || [inq.inquirer_last_name, inq.inquirer_first_name].filter(Boolean).join(', ') || 'N/A';
                    const deceased = [inq.deceased_last_name, inq.deceased_first_name].filter(Boolean).join(', ');
                    const isSelected = selectedInquiry?.id === inq.id;
                    return (
                      <button
                        key={inq.id}
                        onClick={() => setSelectedInquiry(isSelected ? null : inq)}
                        className={`w-full p-3 rounded-md border text-left cursor-pointer ${
                          isSelected
                            ? 'bg-success/10 border-success/30 ring-1 ring-success/25'
                            : 'bg-card border-border hover:bg-muted'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-foreground truncate">{name}</div>
                            {deceased && (
                              <div className="text-[10px] text-muted-fg font-medium mt-0.5">Deceased: {deceased}</div>
                            )}
                            <div className="text-[10px] text-muted-fg mt-0.5">
                              {inq.contact_number || '—'} · {inq.inquiry_date ? new Date(inq.inquiry_date).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}
                            </div>
                          </div>
                          {isSelected && <CheckCircle2 className="w-4 h-4 text-primary shrink-0 mt-0.5" />}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              <div className="flex gap-3 pt-2 border-t border-border">
                <button
                  onClick={() => { setMode('choose'); setSelectedInquiry(null); setInquirySearch(''); }}
                  className="flex-1 bg-muted hover:bg-border text-foreground font-bold py-2.5 rounded-md text-xs cursor-pointer"
                >
                  Back
                </button>
                <button
                  onClick={handleFromInquiry}
                  disabled={!selectedInquiry}
                  className="flex-1 bg-primary hover:bg-primary text-white font-bold py-2.5 rounded-md text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <CheckCircle2 className="w-4 h-4" /> Use Inquiry
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
