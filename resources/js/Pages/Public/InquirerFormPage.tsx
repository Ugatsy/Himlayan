import React, { useState, useEffect, useRef } from 'react';
import { router } from '@inertiajs/react';
import { motion } from 'motion/react';
import {
    User,
    Phone,
    Mail,
    Send,
    CheckCircle2,
    Search,
    MapPin,
    FileText,
    Upload,
    X,
    ClipboardList,
    Info,
    Calculator,
    AlertTriangle,
} from 'lucide-react';
import { Navbar } from '@/Components/Public/Navbar';

interface CemeteryOption {
    id: string;
    name: string;
}

interface LotQuote {
    lot_type: 'single' | 'family';
    lot_count: number;
    area_sqm: number;
    contract_years: number | null;
    rate_per_sqm_year: number | null;
    price: number;
    reference: string;
}

export const InquirerFormPage: React.FC = () => {
    const [inquirerFirstName, setInquirerFirstName] = useState('');
    const [inquirerLastName, setInquirerLastName] = useState('');
    const [inquirerMiddleInitial, setInquirerMiddleInitial] = useState('');
    const [inquirerGender, setInquirerGender] = useState('');
    const [addressNo, setAddressNo] = useState('');
    const [street, setStreet] = useState('');
    const [barangay, setBarangay] = useState('');
    const [town, setTown] = useState('Solano');
    const [contactNumbers, setContactNumbers] = useState<string[]>(['']);
    const [emails, setEmails] = useState<string[]>(['']);
    const [deceasedFirstName, setDeceasedFirstName] = useState('');
    const [deceasedLastName, setDeceasedLastName] = useState('');
    const [deceasedMiddleInitial, setDeceasedMiddleInitial] = useState('');
    const [deceasedGender, setDeceasedGender] = useState('');
    const [deceasedDateOfBirth, setDeceasedDateOfBirth] = useState('');
    const [deceasedDateOfDeath, setDeceasedDateOfDeath] = useState('');
    const [lotType, setLotType] = useState<'single' | 'family'>('single');
    const [lotCount, setLotCount] = useState(1);
    const [message, setMessage] = useState('');

    const [cemeteries, setCemeteries] = useState<CemeteryOption[]>([]);
    const [cemeterySearch, setCemeterySearch] = useState('');
    const [selectedCemetery, setSelectedCemetery] = useState<CemeteryOption | null>(null);
    const [dropdownOpen, setDropdownOpen] = useState(false);
    const [cemeteryLoading, setCemeteryLoading] = useState(true);

    const [certificateFile, setCertificateFile] = useState<File | null>(null);
    const [lotQuote, setLotQuote] = useState<LotQuote | null>(null);

    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [submittedInquiryId, setSubmittedInquiryId] = useState<string | null>(null);
    const [showHeadsUpModal, setShowHeadsUpModal] = useState(false);

    const dropdownRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const fetchCemeteries = async () => {
            try {
                const res = await window.axios.get('/api/inquirer/cemeteries');
                if (res.data?.success && Array.isArray(res.data.data)) {
                    setCemeteries(res.data.data);
                }
            } catch (err) {
                console.error('Error fetching cemeteries:', err);
            } finally {
                setCemeteryLoading(false);
            }
        };
        fetchCemeteries();
    }, []);

    useEffect(() => {
        let cancelled = false;
        const fetchQuote = async () => {
            try {
                const res = await window.axios.get('/api/inquirer/lot-quote', {
                    params: {
                        lot_type: lotType,
                        lot_count: lotType === 'family' ? lotCount : 1,
                    },
                });
                if (!cancelled && res.data?.success) {
                    setLotQuote(res.data.data as LotQuote);
                }
            } catch (err) {
                console.error('Error fetching lot quote:', err);
                if (!cancelled) setLotQuote(null);
            }
        };
        fetchQuote();
        return () => {
            cancelled = true;
        };
    }, [lotType, lotCount]);

    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
                setDropdownOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const filteredCemeteries = cemeteries.filter((c) =>
        c.name.toLowerCase().includes(cemeterySearch.trim().toLowerCase()),
    );

    const formatPeso = (value: number): string =>
        `₱${value.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    const lotChoiceLabel = lotType === 'family'
        ? `Family Lot × ${lotCount} (${lotCount * 2} sq m)`
        : 'Individual Lot (2 sq m)';
    const lotPriceLabel = lotQuote ? ` — ${formatPeso(lotQuote.price)}` : '';

    const handleSelectCemetery = (cemetery: CemeteryOption) => {
        setSelectedCemetery(cemetery);
        setCemeterySearch(cemetery.name);
        setDropdownOpen(false);
    };

    const handleClearCemetery = () => {
        setSelectedCemetery(null);
        setCemeterySearch('');
        setDropdownOpen(true);
    };

    const handleCertificateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0] ?? null;
        if (!file) return;
        if (!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
            setError('Certificate of Death must be a PDF, JPG, PNG or WebP file.');
            e.target.value = '';
            return;
        }
        if (file.size > 10 * 1024 * 1024) {
            setError('Certificate of Death must be 10MB or smaller.');
            e.target.value = '';
            return;
        }
        setError(null);
        setCertificateFile(file);
    };

    const updateContactNumber = (index: number, value: string) => {
        const digits = value.replace(/\D/g, '').slice(0, 11);
        setContactNumbers((prev) => prev.map((p, i) => (i === index ? digits : p)));
    };

    const addContactNumber = () => {
        if (contactNumbers.length >= 3) return;
        setContactNumbers((prev) => [...prev, '']);
    };

    const removeContactNumber = (index: number) => {
        setContactNumbers((prev) => prev.filter((_, i) => i !== index));
    };

    const updateEmail = (index: number, value: string) => {
        setEmails((prev) => prev.map((e, i) => (i === index ? value : e)));
    };

    const addEmail = () => {
        if (emails.length >= 3) return;
        setEmails((prev) => [...prev, '']);
    };

    const removeEmail = (index: number) => {
        setEmails((prev) => prev.filter((_, i) => i !== index));
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const primaryContact = contactNumbers[0]?.trim() ?? '';
        const primaryEmail = emails[0]?.trim() ?? '';
        if (!inquirerFirstName || !inquirerLastName || !primaryContact || !selectedCemetery || !deceasedFirstName || !deceasedLastName) return;
        setError(null);
        setSubmitting(true);

        const additionalContactNumbers = contactNumbers.slice(1).map((p) => p.trim()).filter((p) => p.length > 0);
        const additionalEmails = emails.slice(1).map((em) => em.trim()).filter((em) => em.length > 0);

        const formData = new FormData();
        formData.append('inquirer_first_name', inquirerFirstName);
        formData.append('inquirer_last_name', inquirerLastName);
        if (inquirerMiddleInitial) formData.append('inquirer_middle_initial', inquirerMiddleInitial);
        formData.append('inquirer_gender', inquirerGender);
        const addressParts = [addressNo, street, barangay, town].filter(Boolean).join(', ');
        if (addressParts) formData.append('address', addressParts);
        formData.append('contact_number', primaryContact);
        if (primaryEmail) formData.append('email', primaryEmail);
        additionalContactNumbers.forEach((num) => formData.append('additional_contact_numbers[]', num));
        additionalEmails.forEach((em) => formData.append('additional_emails[]', em));
        formData.append('cemetery_id', selectedCemetery.id);
        formData.append('cemetery_name', selectedCemetery.name);
        formData.append('lot_type', lotType);
        formData.append('lot_count', String(lotCount));
        formData.append('deceased_first_name', deceasedFirstName);
        formData.append('deceased_last_name', deceasedLastName);
        if (deceasedMiddleInitial) formData.append('deceased_middle_initial', deceasedMiddleInitial);
        formData.append('deceased_gender', deceasedGender);
        if (deceasedDateOfBirth) formData.append('deceased_date_of_birth', deceasedDateOfBirth);
        if (deceasedDateOfDeath) formData.append('deceased_date_of_death', deceasedDateOfDeath);
        if (message) formData.append('message', message);
        if (certificateFile) formData.append('certificate_of_death', certificateFile);

        try {
            const res = await window.axios.post('/api/inquirer-inquiries', formData);
            if (res.data?.success) {
                setSubmittedInquiryId(res.data.data.id);
                setShowHeadsUpModal(true);
            } else {
                setError('Something went wrong while submitting. Please try again.');
            }
        } catch (err: any) {
            const validationErrors = err?.response?.data?.errors;
            if (validationErrors) {
                const firstKey = Object.keys(validationErrors)[0];
                setError(validationErrors[firstKey]?.[0] ?? 'Please review your submission.');
            } else {
                setError('Unable to submit your form. Please check your connection and try again.');
            }
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="min-h-screen bg-slate-50 text-slate-900 font-body pt-24 pb-16">
            <Navbar />

            <div className="max-w-4xl mx-auto px-4 sm:px-6">
                <div className="text-center mb-8">
                    <span className="text-xs font-bold uppercase tracking-widest text-emerald-700">
                        Himlayan Public Service
                    </span>
                    <h1 className="text-3xl sm:text-4xl font-heading italic font-bold text-slate-900 mt-1">
                        Inquirer Information Form
                    </h1>
                    <p className="text-slate-600 text-xs sm:text-sm mt-2 max-w-2xl mx-auto">
                        For families requesting memorial services, fill in your details, choose the
                        cemetery where the deceased will be interred, and attach the Certificate of
                        Death. Our RCC Memorial Clerk will review your submission.
                    </p>
                </div>

                {submittedInquiryId ? (
                    <motion.div
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="bg-white border border-emerald-200 rounded-2xl p-8 text-center space-y-4 shadow-sm"
                    >
                        <div className="w-16 h-16 bg-emerald-100 border border-emerald-300 text-emerald-800 rounded-full flex items-center justify-center mx-auto">
                            <CheckCircle2 className="w-8 h-8" />
                        </div>
                        <h2 className="text-2xl font-heading italic font-bold text-slate-900">
                            Submission Received
                        </h2>
                        <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
                            Thank you, <span className="font-bold text-slate-900">{inquirerLastName && inquirerFirstName ? `${inquirerLastName}, ${inquirerFirstName}${inquirerMiddleInitial ? ` ${inquirerMiddleInitial}.` : ''}` : ''}</span>.
                            Your inquirer reference ID is{' '}
                            <span className="font-mono font-bold text-emerald-700">
                                {submittedInquiryId}
                            </span>
                            . We received your submission for{' '}
                            <span className="font-bold text-slate-900">
                                {selectedCemetery?.name}
                            </span>
                            {deceasedFirstName && deceasedLastName && (
                                <>
                                    {' '}
                                    regarding{' '}
                                    <span className="font-bold text-slate-900">{deceasedLastName}, {deceasedFirstName}{deceasedMiddleInitial ? ` ${deceasedMiddleInitial}.` : ''}</span>
                                </>
                            )}
                            . Our RCC Memorial Clerk will contact you via {contactNumbers[0]?.trim() || ''}.
                        </p>
                        <div className="mx-auto max-w-md bg-amber-50 border-2 border-amber-300 rounded-xl px-4 py-3.5 flex items-start gap-2.5 text-left">
                            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                            <p className="text-xs text-amber-800 font-semibold leading-relaxed">
                                Heads up: please visit the Himlayan office carrying the{' '}
                                <span className="font-bold">Death Certificate</span> and payment for your chosen{' '}
                                <span className="font-bold">{lotChoiceLabel}{lotPriceLabel}</span> for approval. Your
                                actual lot will be assigned by the RCC Memorial Clerk.
                            </p>
                        </div>
                        <div className="pt-4 flex justify-center gap-3">
                            <button
                                onClick={() => router.visit('/inquirer-form')}
                                className="bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs px-5 py-2.5 rounded-full font-semibold transition-colors cursor-pointer"
                            >
                                Submit Another Form
                            </button>
                            <button
                                onClick={() => router.visit('/lots')}
                                className="bg-emerald-700 hover:bg-emerald-800 text-white text-xs px-5 py-2.5 rounded-full font-semibold transition-colors cursor-pointer"
                            >
                                Browse Memorial Lots
                            </button>
                        </div>
                    </motion.div>
                ) : (
                    <motion.form
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        onSubmit={handleSubmit}
                        className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm space-y-6"
                    >
                        {error && (
                            <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-xl px-4 py-3 text-xs font-semibold flex items-center gap-2">
                                <Info className="w-4 h-4 shrink-0" />
                                <span>{error}</span>
                            </div>
                        )}

                        {/* Inquirer Section */}
                        <div>
                            <label className="block text-xs font-bold text-emerald-700 mb-2 uppercase tracking-wider">
                                Inquirer Information
                            </label>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                <div>
                                    <label className="block text-[10px] font-semibold text-slate-600 mb-1">Last Name *</label>
                                    <input type="text" required value={inquirerLastName} onChange={(e) => setInquirerLastName(e.target.value)} placeholder="Reyes" className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-emerald-600" />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-semibold text-slate-600 mb-1">First Name *</label>
                                    <input type="text" required value={inquirerFirstName} onChange={(e) => setInquirerFirstName(e.target.value)} placeholder="Juanita" className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-emerald-600" />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-semibold text-slate-600 mb-1">Middle Initial</label>
                                    <input type="text" value={inquirerMiddleInitial} onChange={(e) => setInquirerMiddleInitial(e.target.value)} placeholder="C" maxLength={5} className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-emerald-600" />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-semibold text-slate-600 mb-1">Gender *</label>
                                    <select required value={inquirerGender} onChange={(e) => setInquirerGender(e.target.value)} className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-emerald-600">
                                        <option value="">Select</option>
                                        <option value="male">Male</option>
                                        <option value="female">Female</option>
                                    </select>
                                </div>
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3">
                                <div>
                                    <label className="block text-[10px] font-semibold text-slate-600 mb-1">Address No.</label>
                                    <input type="text" value={addressNo} onChange={(e) => setAddressNo(e.target.value)} placeholder="123" className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-emerald-600" />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-semibold text-slate-600 mb-1">Street</label>
                                    <input type="text" value={street} onChange={(e) => setStreet(e.target.value)} placeholder="Rizal St." className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-emerald-600" />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-semibold text-slate-600 mb-1">Barangay</label>
                                    <input type="text" value={barangay} onChange={(e) => setBarangay(e.target.value)} placeholder="San Luis" className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-emerald-600" />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-semibold text-slate-600 mb-1">Town</label>
                                    <input type="text" required value={town} onChange={(e) => setTown(e.target.value)} placeholder="Solano" className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-emerald-600" />
                                </div>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1">
                                    Contact Phone Number *
                                </label>
                                <div className="space-y-2">
                                    {contactNumbers.map((num, index) => (
                                        <div className="relative" key={index}>
                                            <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                                            <input
                                                type="tel"
                                                inputMode="numeric"
                                                maxLength={11}
                                                pattern="[0-9]{11}"
                                                required={index === 0}
                                                value={num}
                                                onChange={(e) => updateContactNumber(index, e.target.value)}
                                                placeholder={index === 0 ? '09171234567' : 'Additional 11-digit number...'}
                                                className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-9 pr-16 py-2 text-xs text-slate-900 focus:outline-none focus:border-emerald-600"
                                            />
                                            {index !== contactNumbers.length - 1 || contactNumbers.length >= 3 ? (
                                                <button type="button" onClick={() => removeContactNumber(index)} title="Remove this phone number" className="absolute right-2 top-1.5 w-6 h-6 flex items-center justify-center rounded-full bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold cursor-pointer">×</button>
                                            ) : (
                                                <button type="button" onClick={addContactNumber} title="Add another phone number" className="absolute right-2 top-1.5 w-6 h-6 flex items-center justify-center rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold cursor-pointer">+</button>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1">
                                    Email Address (Optional)
                                </label>
                                <div className="space-y-2">
                                    {emails.map((em, index) => (
                                        <div className="relative" key={index}>
                                            <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                                            <input
                                                type="email"
                                                value={em}
                                                onChange={(e) => updateEmail(index, e.target.value)}
                                                placeholder={index === 0 ? 'you@example.com' : 'Additional email...'}
                                                className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-9 pr-16 py-2 text-xs text-slate-900 focus:outline-none focus:border-emerald-600"
                                            />
                                            {index !== emails.length - 1 || emails.length >= 3 ? (
                                                <button type="button" onClick={() => removeEmail(index)} title="Remove this email address" className="absolute right-2 top-1.5 w-6 h-6 flex items-center justify-center rounded-full bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold cursor-pointer">×</button>
                                            ) : (
                                                <button type="button" onClick={addEmail} title="Add another email address" className="absolute right-2 top-1.5 w-6 h-6 flex items-center justify-center rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold cursor-pointer">+</button>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>

                        {/* Deceased Section */}
                        <div>
                            <label className="block text-xs font-bold text-rose-600 mb-2 uppercase tracking-wider">
                                Deceased Person Information *
                            </label>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                <div>
                                    <label className="block text-[10px] font-semibold text-slate-600 mb-1">Last Name *</label>
                                    <input type="text" required value={deceasedLastName} onChange={(e) => setDeceasedLastName(e.target.value)} placeholder="Dela Cruz" className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-emerald-600" />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-semibold text-slate-600 mb-1">First Name *</label>
                                    <input type="text" required value={deceasedFirstName} onChange={(e) => setDeceasedFirstName(e.target.value)} placeholder="Maria" className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-emerald-600" />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-semibold text-slate-600 mb-1">Middle Initial</label>
                                    <input type="text" value={deceasedMiddleInitial} onChange={(e) => setDeceasedMiddleInitial(e.target.value)} placeholder="S" maxLength={5} className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-emerald-600" />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-semibold text-slate-600 mb-1">Gender *</label>
                                    <select required value={deceasedGender} onChange={(e) => setDeceasedGender(e.target.value)} className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-emerald-600">
                                        <option value="">Select</option>
                                        <option value="male">Male</option>
                                        <option value="female">Female</option>
                                    </select>
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3 mt-3">
                                <div>
                                    <label className="block text-[10px] font-semibold text-slate-600 mb-1">Date of Birth</label>
                                    <input type="date" value={deceasedDateOfBirth} onChange={(e) => setDeceasedDateOfBirth(e.target.value)} className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-emerald-600" />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-semibold text-slate-600 mb-1">Date of Death</label>
                                    <input type="date" value={deceasedDateOfDeath} onChange={(e) => setDeceasedDateOfDeath(e.target.value)} className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-emerald-600" />
                                </div>
                            </div>
                        </div>

                        {/* Lot Type Selection */}
                        <div>
                            <label className="block text-xs font-bold text-slate-700 mb-2 uppercase tracking-wider">
                                Lot Type *
                            </label>
                            <div className="flex gap-4 mb-3">
                                <label className={`flex items-center gap-2 px-4 py-2.5 rounded-xl border-2 cursor-pointer transition-all text-xs font-bold ${
                                    lotType === 'single'
                                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                                }`}>
                                    <input
                                        type="radio"
                                        name="lotType"
                                        value="single"
                                        checked={lotType === 'single'}
                                        onChange={() => { setLotType('single'); setLotCount(1); }}
                                        className="accent-emerald-600"
                                    />
                                    Individual Lot
                                </label>
                                <label className={`flex items-center gap-2 px-4 py-2.5 rounded-xl border-2 cursor-pointer transition-all text-xs font-bold ${
                                    lotType === 'family'
                                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                                }`}>
                                    <input
                                        type="radio"
                                        name="lotType"
                                        value="family"
                                        checked={lotType === 'family'}
                                        onChange={() => setLotType('family')}
                                        className="accent-emerald-600"
                                    />
                                    Family Lot
                                </label>
                            </div>

                            {lotType === 'single' ? (
                                <div className="bg-emerald-50/70 p-3.5 rounded-2xl border border-emerald-100">
                                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                                        <span className="text-[11px] font-bold text-slate-700">
                                            Individual Lot — 1 slot (fixed)
                                        </span>
                                        {lotQuote && (
                                            <span className="text-base font-heading font-bold text-emerald-800">
                                                {formatPeso(lotQuote.price)}
                                            </span>
                                        )}
                                    </div>
                                    <p className="mt-1 text-[10px] font-medium text-slate-500 leading-relaxed">
                                        Standard lot size: 1 m × 2 m (2 sq m).
                                        {lotQuote
                                            ? ` Current price per the active municipal ordinance (${lotQuote.reference}).`
                                            : ' Current price per the active municipal ordinance.'}
                                    </p>
                                </div>
                            ) : (
                                <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-150">
                                    <label className="block text-[11px] font-bold text-slate-600 mb-1.5">
                                        I am applying to rent a ... lots <span className="text-slate-400 font-medium">(size basis · 1 lot = 2 sq m)</span>
                                    </label>
                                    <div className="flex flex-wrap gap-1.5">
                                        {['one', 'two', 'three', 'four', 'five'].map((word, i) => {
                                            const n = i + 1;
                                            const active = lotCount === n;
                                            return (
                                                <button
                                                    key={word}
                                                    type="button"
                                                    onClick={() => setLotCount(n)}
                                                    className={`px-3 py-1.5 rounded-lg border text-[11px] font-bold transition-all cursor-pointer active:scale-95 ${
                                                        active
                                                            ? 'bg-emerald-700 border-emerald-700 text-white shadow-sm'
                                                            : 'bg-white border-slate-200 text-slate-600 hover:border-emerald-600'
                                                    }`}
                                                >
                                                    [ {active ? 'X' : '  '} ] {word}
                                                </button>
                                            );
                                        })}
                                    </div>

                                    <div className="mt-3 bg-white border border-slate-200 rounded-xl px-3.5 py-3">
                                        <div className="flex items-center gap-1.5 mb-1.5">
                                            <Calculator className="w-3.5 h-3.5 text-emerald-700" />
                                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                                Ordinance Computation
                                            </span>
                                        </div>
                                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[11px] font-semibold text-slate-600">
                                            <span>{lotCount} {lotCount === 1 ? 'lot' : 'lots'} × 2 sq m = {(lotCount * 2)} sq m</span>
                                            {lotQuote && (
                                                <>
                                                    <span className="text-slate-300">·</span>
                                                    <span>
                                                        × {formatPeso(lotQuote.rate_per_sqm_year ?? 0)}/sq m/yr × {lotQuote.contract_years ?? 10} yrs =
                                                    </span>
                                                    <span className="ml-auto text-sm font-heading font-bold text-emerald-800">
                                                        {formatPeso(lotQuote.price)}
                                                    </span>
                                                </>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            )}

                            <p className="mt-3 flex items-start gap-1.5 text-[10px] font-medium text-slate-500 leading-relaxed">
                                <Info className="w-3.5 h-3.5 shrink-0 mt-px text-slate-400" />
                                The next available lot will be assigned by the RCC Memorial Clerk based on availability.
                            </p>

                            <div className="mt-2 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 flex items-start gap-2">
                                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                                <p className="text-[10px] font-semibold text-amber-800 leading-relaxed">
                                    Heads up: after submitting this form, please proceed to the Himlayan office carrying
                                    the <span className="font-bold">Death Certificate</span> and payment for your chosen{' '}
                                    <span className="font-bold">{lotChoiceLabel}{lotPriceLabel}</span>. These are required
                                    before your request can be reviewed and approved by the RCC Memorial Clerk.
                                </p>
                            </div>
                        </div>

                        {/* Cemetery search dropdown */}
                        <div ref={dropdownRef} className="relative">
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                                Select Cemetery *
                            </label>
                            <div className="relative">
                                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                                <input
                                    type="text"
                                    value={cemeterySearch}
                                    onChange={(e) => {
                                        setCemeterySearch(e.target.value);
                                        if (selectedCemetery && e.target.value !== selectedCemetery.name) {
                                            setSelectedCemetery(null);
                                        }
                                        setDropdownOpen(true);
                                    }}
                                    onFocus={() => setDropdownOpen(true)}
                                    placeholder={
                                        cemeteryLoading
                                            ? 'Loading available cemeteries...'
                                            : 'Search for a cemetery...'
                                    }
                                    disabled={cemeteryLoading}
                                    className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-9 pr-9 py-2 text-xs text-slate-900 focus:outline-none focus:border-emerald-600 disabled:opacity-60"
                                />
                                {selectedCemetery && (
                                    <button
                                        type="button"
                                        onClick={handleClearCemetery}
                                        className="absolute right-2.5 top-1.5 text-slate-400 hover:text-slate-700 p-0.5 cursor-pointer"
                                        title="Clear selection"
                                    >
                                        <X className="w-4 h-4" />
                                    </button>
                                )}
                            </div>

                            {dropdownOpen && !cemeteryLoading && (
                                <div className="absolute z-20 mt-1.5 w-full bg-white border border-slate-200 rounded-xl shadow-lg max-h-56 overflow-y-auto">
                                    {filteredCemeteries.length === 0 ? (
                                        <div className="px-4 py-3 text-xs text-slate-500 italic flex items-center gap-2">
                                            <MapPin className="w-3.5 h-3.5" />
                                            No cemeteries match "{cemeterySearch}".
                                        </div>
                                    ) : (
                                        filteredCemeteries.map((c) => (
                                            <button
                                                type="button"
                                                key={c.id}
                                                onClick={() => handleSelectCemetery(c)}
                                                className={`w-full text-left px-4 py-2.5 text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer ${
                                                    selectedCemetery?.id === c.id
                                                        ? 'bg-emerald-50 text-emerald-800'
                                                        : 'text-slate-700 hover:bg-slate-50'
                                                }`}
                                            >
                                                <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                                {c.name}
                                            </button>
                                        ))
                                    )}
                                </div>
                            )}
                        </div>

                        {/* Certificate of Death upload */}
                        <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                                Certificate of Death (Optional)
                            </label>
                            <label
                                className={`flex flex-col items-center justify-center border-2 border-dashed rounded-2xl px-4 py-6 cursor-pointer transition-colors ${
                                    certificateFile
                                        ? 'border-emerald-300 bg-emerald-50/60'
                                        : 'border-slate-300 bg-slate-50 hover:border-emerald-400 hover:bg-emerald-50/40'
                                }`}
                            >
                                <input
                                    type="file"
                                    accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                                    onChange={handleCertificateChange}
                                    className="hidden"
                                />
                                {certificateFile ? (
                                    <div className="flex items-center gap-3 w-full justify-center">
                                        <FileText className="w-8 h-8 text-emerald-700" />
                                        <div className="text-left">
                                            <span className="text-xs font-bold text-emerald-800 block max-w-[220px] truncate">
                                                {certificateFile.name}
                                            </span>
                                            <span className="text-[10px] text-emerald-700 font-semibold">
                                                {(certificateFile.size / 1024).toFixed(0)} KB · attached
                                            </span>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="flex flex-col items-center gap-1.5 text-center">
                                        <Upload className="w-8 h-8 text-slate-400" />
                                        <span className="text-xs font-bold text-slate-600">
                                            Click to upload the Certificate of Death
                                        </span>
                                        <span className="text-[10px] text-slate-400 font-semibold">
                                            PDF, JPG, PNG or WebP · max 10MB
                                        </span>
                                    </div>
                                )}
                            </label>
                        </div>

                        <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                                Additional Message (Optional)
                            </label>
                            <textarea
                                rows={4}
                                value={message}
                                onChange={(e) => setMessage(e.target.value)}
                                placeholder="Any additional details for the RCC Memorial Clerk..."
                                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-emerald-600"
                            />
                        </div>

                        <button
                            type="submit"
                            disabled={submitting}
                            className="w-full bg-emerald-700 hover:bg-emerald-800 text-white font-bold py-3.5 rounded-xl text-xs flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer disabled:opacity-50"
                        >
                            <Send className="w-4 h-4" />
                            <span>
                                {submitting ? 'Submitting Form...' : 'Submit Inquirer Form'}
                            </span>
                        </button>
                    </motion.form>
                )}
            </div>

            {showHeadsUpModal && (
                <div
                    className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center px-4"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="heads-up-title"
                >
                    <motion.div
                        initial={{ opacity: 0, scale: 0.95, y: 8 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        className="bg-white rounded-2xl border-2 border-amber-300 shadow-xl max-w-md w-full p-6 sm:p-7 space-y-4 text-center"
                    >
                        <div className="w-14 h-14 bg-amber-100 border border-amber-300 text-amber-700 rounded-full flex items-center justify-center mx-auto">
                            <AlertTriangle className="w-7 h-7" />
                        </div>
                        <h3 id="heads-up-title" className="text-xl font-heading italic font-bold text-slate-900">
                            Heads Up!
                        </h3>
                        <p className="text-xs text-slate-600 leading-relaxed">
                            Please proceed to the <span className="font-bold text-slate-900">Himlayan office</span> carrying
                            the <span className="font-bold text-amber-700">Death Certificate</span> and payment for your
                            chosen{' '}
                            <span className="font-bold text-amber-700">{lotChoiceLabel}{lotPriceLabel}</span>. These are
                            required before your request can be reviewed and approved by the RCC Memorial Clerk.
                        </p>
                        <p className="text-[11px] font-semibold text-slate-500">
                            The next available lot will be assigned by the RCC Memorial Clerk based on availability.
                        </p>
                        <button
                            type="button"
                            onClick={() => setShowHeadsUpModal(false)}
                            className="w-full bg-amber-500 hover:bg-amber-600 text-white font-bold py-3 rounded-xl text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                        >
                            I Understand
                        </button>
                    </motion.div>
                </div>
            )}
        </div>
    );
};

export default InquirerFormPage;
