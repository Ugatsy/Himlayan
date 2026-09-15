import React, { useEffect, useState } from 'react';
import {
  DollarSign,
  MessageSquare,
  Activity,
  ShieldCheck,
  ArrowUpRight,
  Clock,
  ArrowRight,
  Inbox,
  Briefcase,
  Calendar,
  CheckCircle2,
  User as UserIcon,
  FileText,
  MapPin,
  CreditCard,
  BadgeCheck,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { router, usePage } from '@inertiajs/react';
import type { ReactNode } from 'react';
import { ActivityLog, Contract, Inquiry, Burial } from '@/types';
import { AuthUser } from '@/types/inertia';
import RccLayout from '@/Layouts/RccLayout';
import NextActionBadge from '@/Components/Contracts/NextActionBadge';

export default function RccDashboardPage() {
  const user = usePage().props.auth.user as AuthUser | null;

  const [stats, setStats] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);

  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [burials, setBurials] = useState<Burial[]>([]);
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [activeTab, setActiveTab] = useState<'burials' | 'inquiries' | 'activity' | 'workqueue'>('workqueue');

  useEffect(() => {
    const fetchDashboard = async () => {
      try {
        const [dashRes, inqRes, burRes, ctrRes] = await Promise.all([
          window.axios.get('/api/dashboard'),
          window.axios.get('/api/inquiries'),
          window.axios.get('/api/burials'),
          window.axios.get('/api/contracts'),
        ]);

        if (dashRes.data?.success) {
          setStats(dashRes.data.data);
        }
        if (inqRes.data?.success) {
          setInquiries(inqRes.data.data);
        }
        if (burRes.data?.success) {
          setBurials(burRes.data.data);
        }
        if (ctrRes.data?.success) {
          setContracts(ctrRes.data.data);
        }
      } catch (err) {
        console.error('Error fetching dashboard stats:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchDashboard();
  }, []);

  if (loading) {
    return (
      <div className="py-20 text-center text-slate-400">
        <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-500 mb-2" />
        <p className="text-xs">Loading dashboard metrics...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <span className="text-xs font-bold uppercase tracking-widest text-emerald-700">
          RCC Clerk Workspace
        </span>
        <h1 className="text-2xl font-heading italic font-bold text-slate-900 mt-0.5">
          Clerk Dashboard
        </h1>
      </div>

      {/* Welcome Banner */}
      <div className="bg-gradient-to-r from-emerald-800 to-emerald-950 text-white rounded-3xl p-6 shadow-md relative overflow-hidden">
        <div className="absolute right-0 top-0 bottom-0 opacity-10 pointer-events-none flex items-center">
          <ShieldCheck className="w-64 h-64 -mr-16" />
        </div>
        <div className="relative z-10 space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 bg-emerald-700/40 rounded-full text-[11px] font-bold tracking-wider uppercase border border-emerald-500/20 backdrop-blur-xs">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            Active Work Session
          </div>
          <h2 className="text-2xl font-heading font-bold italic tracking-wide">
            Welcome back, {user?.full_name?.split(' ')[0] || 'Clerk'}!
          </h2>
          <p className="text-xs text-emerald-100 font-medium max-w-xl">
            Cemetery operations are running smoothly. Today, you have <span className="font-bold text-white underline decoration-emerald-400">{inquiries.filter(i => i.status === 'pending').length} pending inquiries</span> and <span className="font-bold text-white underline decoration-amber-400">{burials.filter(b => b.burial_status === 'scheduled').length} scheduled interments</span> requiring your attention.
          </p>
          <div className="pt-2 flex items-center gap-4 text-xs font-semibold text-emerald-200">
            <span className="flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })}
            </span>
            <span>&bull;</span>
            <span>Himlayan Memorial Portal v1.2</span>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* KPI 1: Scheduled Interments */}
        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs flex items-center justify-between transition-all hover:shadow-md hover:border-slate-300">
          <div className="space-y-1">
            <span className="text-[11px] text-slate-400 uppercase tracking-wider font-bold">Scheduled Burials</span>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-heading italic font-bold text-slate-900">
                {burials.filter(b => b.burial_status === 'scheduled').length}
              </span>
              <span className="text-xs text-slate-400 font-semibold">upcoming</span>
            </div>
            <span className="text-[10px] text-slate-500 block">
              {burials.filter(b => b.burial_status === 'completed').length} completed interments
            </span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-100 flex items-center justify-center text-amber-600">
            <Calendar className="w-6 h-6" />
          </div>
        </div>

        {/* KPI 2: Pending Inquiries */}
        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs flex items-center justify-between transition-all hover:shadow-md hover:border-slate-300">
          <div className="space-y-1">
            <span className="text-[11px] text-slate-400 uppercase tracking-wider font-bold">Pending Inquiries</span>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-heading italic font-bold text-rose-600">
                {inquiries.filter(i => i.status === 'pending').length}
              </span>
              <span className="text-xs text-rose-500 font-semibold">requires reply</span>
            </div>
            <span className="text-[10px] text-slate-500 block">
              {inquiries.filter(i => i.status === 'completed').length} reviewed & resolved
            </span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-rose-50 border border-rose-100 flex items-center justify-center text-rose-600">
            <MessageSquare className="w-6 h-6" />
          </div>
        </div>

        {/* KPI 3: Active Contracts */}
        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs flex items-center justify-between transition-all hover:shadow-md hover:border-slate-300">
          <div className="space-y-1">
            <span className="text-[11px] text-slate-400 uppercase tracking-wider font-bold">Active Deeds</span>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-heading italic font-bold text-emerald-700">
                {(stats?.activeContracts as number) || 0}
              </span>
              <span className="text-xs text-slate-400 font-semibold">deeds registered</span>
            </div>
            <span className="text-[10px] text-slate-500 block">
              Plots Section A - D active
            </span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-700">
            <Briefcase className="w-6 h-6" />
          </div>
        </div>

        {/* KPI 4: Total Revenue */}
        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs flex items-center justify-between transition-all hover:shadow-md hover:border-slate-300">
          <div className="space-y-1">
            <span className="text-[11px] text-slate-400 uppercase tracking-wider font-bold">Total Collections</span>
            <div className="flex items-baseline gap-1.5">
              <span className="text-xl font-heading italic font-bold text-slate-900">
                ₱{(stats?.totalRevenue as number)?.toLocaleString() || '12,500'}
              </span>
            </div>
            <span className="text-[10px] text-emerald-700 font-semibold block">
              Official receipts logged
            </span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-slate-50 border border-slate-200/50 flex items-center justify-center text-slate-700">
            <DollarSign className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* Work Queue - Needs Attention */}
      <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
        <div className="border-b border-slate-100 bg-slate-50/50 px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Briefcase className="w-4 h-4 text-emerald-700" />
            <span className="text-xs font-bold uppercase tracking-wider text-slate-700">Needs Attention</span>
          </div>
          <div className="flex items-center gap-1.5 self-start sm:self-auto overflow-x-auto">
            <button
              onClick={() => setActiveTab('workqueue')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'workqueue'
                  ? 'bg-emerald-700 text-white shadow-sm'
                  : 'bg-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-100'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Contracts</span>
              <span className={`text-[9px] px-1.5 py-0.5 rounded-full font-extrabold ${activeTab === 'workqueue' ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-700'}`}>
                {contracts.filter(c => c.status !== 'released' && c.status !== 'cancelled').length}
              </span>
            </button>
            <button
              onClick={() => setActiveTab('inquiries')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'inquiries'
                  ? 'bg-emerald-700 text-white shadow-sm'
                  : 'bg-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-100'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Inquiries</span>
              {inquiries.filter(i => i.status === 'pending').length > 0 && (
                <span className="w-2 h-2 rounded-full bg-rose-500" />
              )}
            </button>
            <button
              onClick={() => setActiveTab('burials')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'burials'
                  ? 'bg-emerald-700 text-white shadow-sm'
                  : 'bg-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-100'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Burials</span>
              <span className={`text-[9px] px-1.5 py-0.5 rounded-full font-extrabold ${activeTab === 'burials' ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-700'}`}>
                {burials.filter(b => b.burial_status === 'scheduled').length}
              </span>
            </button>
            <button
              onClick={() => setActiveTab('activity')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'activity'
                  ? 'bg-emerald-700 text-white shadow-sm'
                  : 'bg-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-100'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              <span>Activity</span>
            </button>
          </div>
        </div>

        <div className="p-6">
          <AnimatePresence mode="wait">
            {activeTab === 'workqueue' && (
              <motion.div
                key="tab-workqueue"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.15 }}
                className="space-y-4"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">Contracts Needing Action</h4>
                    <p className="text-[10px] text-slate-400">Click a contract to open it directly in the workspace</p>
                  </div>
                  <button
                    onClick={() => router.visit('/rcc/contracts')}
                    className="text-xs text-emerald-700 hover:text-emerald-800 font-bold flex items-center gap-1 hover:underline cursor-pointer"
                  >
                    <span>View All</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Grouped status counts */}
                {contracts.filter(c => c.status !== 'released' && c.status !== 'cancelled').length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {[
                      { status: 'draft', label: 'Draft', color: 'bg-slate-100 text-slate-600 border-slate-200' },
                      { status: 'for_plot_assignment', label: 'Needs Plot', color: 'bg-amber-50 text-amber-700 border-amber-200' },
                      { status: 'rental_computed', label: 'Awaiting Payment', color: 'bg-sky-50 text-sky-700 border-sky-200' },
                      { status: 'paid', label: 'Paid', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
                      { status: 'pending_approval', label: 'Pending Approval', color: 'bg-violet-50 text-violet-700 border-violet-200' },
                      { status: 'approved', label: 'Approved', color: 'bg-blue-50 text-blue-700 border-blue-200' },
                    ].map(({ status, label, color }) => {
                      const count = contracts.filter(c => c.status === status).length;
                      if (count === 0) return null;
                      return (
                        <span key={status} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold border ${color}`}>
                          {label}: {count}
                        </span>
                      );
                    })}
                  </div>
                )}

                {contracts.filter(c => c.status !== 'released' && c.status !== 'cancelled').length === 0 ? (
                  <div className="py-12 text-center border-2 border-dashed border-slate-100 rounded-2xl">
                    <Inbox className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-xs text-slate-400 font-medium">All contracts are finalized. Great work!</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {contracts
                      .filter(c => c.status !== 'released' && c.status !== 'cancelled')
                      .slice(0, 8)
                      .map((c) => {
                        const plotAssigned = Boolean(c.plot_id || c.plot);
                        return (
                          <button
                            key={c.id}
                            onClick={() => router.visit(`/rcc/contracts?contract=${c.id}`)}
                            className="w-full p-3 rounded-xl border border-slate-100 hover:border-emerald-200 bg-white hover:bg-emerald-50/50 transition-all cursor-pointer text-left flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-[10px] font-bold text-emerald-700">{c.contract_number || c.id.slice(-8)}</span>
                                <NextActionBadge
                                  status={c.status}
                                  plotAssigned={plotAssigned}
                                  approvedByTreasurer={c.approved_by_treasurer_at}
                                  approvedByMayor={c.approved_by_mayor_at}
                                />
                              </div>
                              <div className="text-xs font-bold text-slate-900 mt-1 truncate">{c.client?.full_name || 'N/A'}</div>
                              <div className="text-[10px] text-slate-500 font-medium">
                                {plotAssigned ? `Lot #${c.plot?.plot_number}` : 'No plot'} · ₱{(c.total_amount || 0).toLocaleString()}
                              </div>
                            </div>
                            <ArrowRight className="w-4 h-4 text-slate-300 shrink-0" />
                          </button>
                        );
                      })}
                  </div>
                )}
              </motion.div>
            )}

            {activeTab === 'burials' && (
              <motion.div
                key="tab-burials"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.15 }}
                className="space-y-4"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">Scheduled Interments</h4>
                    <p className="text-[10px] text-slate-400">Chronological schedule of incoming burial services</p>
                  </div>
                </div>

                {burials.length === 0 ? (
                  <div className="py-12 text-center border-2 border-dashed border-slate-100 rounded-2xl">
                    <Inbox className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-xs text-slate-400 font-medium">No burial services are currently scheduled.</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs text-slate-600">
                      <thead className="bg-slate-50 text-slate-500 uppercase text-[9px] tracking-wider border-b border-slate-100">
                        <tr>
                          <th className="p-3 font-bold">Deceased</th>
                          <th className="p-3 font-bold">Schedule</th>
                          <th className="p-3 font-bold">Plot</th>
                          <th className="p-3 font-bold text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {burials.slice(0, 5).map((b) => (
                          <tr key={b.id} className="hover:bg-slate-50/50 transition-colors">
                            <td className="p-3 font-bold text-slate-900">{b.deceased_name}</td>
                            <td className="p-3 font-medium text-slate-800">
                              {new Date(b.burial_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                            </td>
                            <td className="p-3 font-mono text-[11px] text-slate-600 font-bold">{b.plot_id || '—'}</td>
                            <td className="p-3 text-right">
                              <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                b.burial_status === 'scheduled' ? 'bg-amber-50 text-amber-700 border border-amber-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              }`}>
                                {b.burial_status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </motion.div>
            )}

            {activeTab === 'inquiries' && (
              <motion.div
                key="tab-inquiries"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.15 }}
                className="space-y-4"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">Client Inquiries</h4>
                    <p className="text-[10px] text-slate-400">Public inquiries from visitors</p>
                  </div>
                </div>

                {inquiries.length === 0 ? (
                  <div className="py-12 text-center border-2 border-dashed border-slate-100 rounded-2xl">
                    <Inbox className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-xs text-slate-400 font-medium">No customer inquiries submitted yet.</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {inquiries.slice(0, 5).map((inq) => (
                      <div key={inq.id} className="p-3 rounded-xl border border-slate-100 hover:bg-slate-50 transition-colors flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <span className="font-bold text-slate-900 text-xs">{inq.full_name || inq.client?.full_name}</span>
                          <span className={`ml-2 inline-flex px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase ${inq.status === 'pending' ? 'bg-rose-50 text-rose-700 border border-rose-100' : 'bg-emerald-50 text-emerald-700 border border-emerald-100'}`}>
                            {inq.status}
                          </span>
                        </div>
                        <button
                          onClick={() => router.visit('/rcc/contracts')}
                          className="bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-[10px] py-1 px-2.5 rounded-lg shrink-0"
                        >
                          Convert
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </motion.div>
            )}

            {activeTab === 'activity' && (
              <motion.div
                key="tab-activity"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.15 }}
                className="space-y-4"
              >
                <div>
                  <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">Live System Events</h4>
                  <p className="text-[10px] text-slate-400">Activity stream representing secure platform auditing</p>
                </div>

                <div className="space-y-3 max-h-[350px] overflow-y-auto pr-2">
                  {(stats?.recentActivity as ActivityLog[])?.slice(0, 6).map((log: ActivityLog) => (
                    <div key={log.id} className="flex gap-4 p-4 rounded-xl border border-slate-100 hover:border-slate-200 bg-slate-50/50 hover:bg-slate-50 transition-colors">
                      <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0 shadow-inner">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      </div>
                      <div>
                        <p className="text-sm text-slate-900">
                          <span className="font-bold text-emerald-700">{log.action}</span> - {log.description}
                        </p>
                        <div className="flex gap-3 mt-1.5 text-xs text-slate-500 font-medium">
                          <span className="font-mono text-[10px]">{log.user_email || 'System'}</span>
                          <span>&bull;</span>
                          <span>{log.created_at ? new Date(log.created_at).toLocaleString() : ''}</span>
                          <span>&bull;</span>
                          <span className="uppercase text-[9px] font-extrabold tracking-wider text-slate-400 bg-slate-200/55 px-1.5 py-0.5 rounded-md">{log.module}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

RccDashboardPage.layout = (page: ReactNode) => <RccLayout>{page}</RccLayout>;
