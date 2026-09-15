import React, { Suspense, useEffect, useState } from 'react';
import {
  Grid,
  DollarSign,
  Activity,
  ShieldCheck,
  ArrowUpRight,
  TrendingUp,
  Users,
} from 'lucide-react';
import { router, usePage } from '@inertiajs/react';
import type { ReactNode } from 'react';
import { ActivityLog } from '@/types';
import { AuthUser } from '@/types/inertia';
import AdminLayout from '@/Layouts/AdminLayout';

const DashboardCharts = React.lazy(() => import('@/Components/Admin/DashboardCharts'));

export default function DashboardPage() {
  const user = usePage().props.auth.user as AuthUser | null;

  const [stats, setStats] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchDashboard = async () => {
      try {
        const dashRes = await window.axios.get('/api/dashboard');
        if (dashRes.data?.success) {
          setStats(dashRes.data.data);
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
        <p className="text-xs">Loading admin dashboard metrics...</p>
      </div>
    );
  }

  const plotStatusData = [
    { name: 'Available', value: (stats?.availablePlots as number) || 0, color: '#10b981' },
    { name: 'Reserved', value: (stats?.reservedPlots as number) || 0, color: '#f59e0b' },
    { name: 'Occupied', value: (stats?.occupiedPlots as number) || 0, color: '#f43f5e' },
  ];

  const monthlyRevenueData = [
    { month: 'Jan', revenue: 15000 },
    { month: 'Feb', revenue: 22000 },
    { month: 'Mar', revenue: 35000 },
    { month: 'Apr', revenue: 28000 },
    { month: 'May', revenue: 42000 },
    { month: 'Jun', revenue: 38000 },
    { month: 'Jul', revenue: (stats?.totalRevenue as number) || 25000 },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <span className="text-xs font-bold uppercase tracking-widest text-emerald-700">
          Administrator Overview
        </span>
        <h1 className="text-2xl font-heading italic font-bold text-slate-900 mt-0.5">
          Admin Dashboard
        </h1>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-xs text-slate-500 block mb-1">Total Mapped Plots</span>
            <span className="text-2xl font-heading italic font-bold text-slate-900">{(stats?.totalPlots as number) || 80}</span>
            <span className="text-[10px] text-emerald-700 font-semibold block mt-1">Sections A - D Active</span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-700">
            <Grid className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-xs text-slate-500 block mb-1">Occupancy Rate</span>
            <span className="text-2xl font-heading italic font-bold text-amber-600">{(stats?.occupancyRate as number) || 0}%</span>
            <span className="text-[10px] text-slate-500 block mt-1">{(stats?.occupiedPlots as number) || 0} Occupied / Reserved</span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-100 flex items-center justify-center text-amber-600">
            <TrendingUp className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-xs text-slate-500 block mb-1">Total Collections</span>
            <span className="text-2xl font-heading italic font-bold text-emerald-700">₱{(stats?.totalRevenue as number)?.toLocaleString()}</span>
            <span className="text-[10px] text-slate-500 block mt-1">Logged Official Receipts</span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-700">
            <DollarSign className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-xs text-slate-500 block mb-1">Staff Access</span>
            <span className="text-2xl font-heading italic font-bold text-sky-600">12</span>
            <span className="text-[10px] text-slate-500 block mt-1">Active Admin / RCC Accounts</span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-sky-50 border border-sky-100 flex items-center justify-center text-sky-600">
            <Users className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* Analytics Charts */}
      <Suspense fallback={<div className="bg-white border border-slate-200/80 rounded-2xl p-6 shadow-xs h-64 animate-pulse" />}>
        <DashboardCharts plotStatusData={plotStatusData} monthlyRevenueData={monthlyRevenueData} />
      </Suspense>

      {/* Recent Activity Table */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-heading font-bold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>System Security & Audit Logs</span>
          </h3>
          <button
            onClick={() => router.visit('/admin/audit')}
            className="text-xs text-emerald-700 hover:text-emerald-800 font-semibold hover:underline cursor-pointer flex items-center gap-1"
          >
            <span>View Full Audit Trail</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-600">
            <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200">
              <tr>
                <th className="p-3 font-bold">Timestamp</th>
                <th className="p-3 font-bold">Module</th>
                <th className="p-3 font-bold">Action</th>
                <th className="p-3 font-bold">User</th>
                <th className="p-3 font-bold">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(stats?.recentActivity as ActivityLog[])?.slice(0, 5).map((log: ActivityLog) => (
                <tr key={log.id} className="hover:bg-slate-50/80 transition-colors">
                  <td className="p-3 font-mono text-[10px] text-slate-400">{log.created_at ? new Date(log.created_at).toLocaleString() : ''}</td>
                  <td className="p-3 font-bold text-emerald-700">
                    <span className="bg-emerald-50 text-emerald-700 px-2 py-1 rounded text-[9px] uppercase tracking-wider">{log.module}</span>
                  </td>
                  <td className="p-3 font-bold text-slate-900">{log.action}</td>
                  <td className="p-3 text-slate-600 flex items-center gap-2">
                    <div className="w-5 h-5 rounded-full bg-slate-200 flex items-center justify-center text-[9px] font-bold text-slate-600 uppercase">
                      {log.user_email?.substring(0, 2) || 'SY'}
                    </div>
                    {log.user_email || 'System'}
                  </td>
                  <td className="p-3 text-slate-500 truncate max-w-[200px]">{log.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="md:hidden space-y-3">
          {(stats?.recentActivity as ActivityLog[])?.slice(0, 5).map((log: ActivityLog) => (
            <div key={log.id} className="border border-slate-100 rounded-xl p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider">{log.module}</span>
                <span className="font-mono text-[10px] text-slate-400">
                  {log.created_at ? new Date(log.created_at).toLocaleString() : ''}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-5 h-5 rounded-full bg-slate-200 flex items-center justify-center text-[9px] font-bold text-slate-600 uppercase shrink-0">
                  {log.user_email?.substring(0, 2) || 'SY'}
                </div>
                <span className="text-xs font-bold text-slate-900">{log.action}</span>
                <span className="text-[11px] text-slate-500 truncate">{log.user_email || 'System'}</span>
              </div>
              <p className="text-[11px] text-slate-500 leading-snug">{log.description}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

DashboardPage.layout = (page: ReactNode) => <AdminLayout>{page}</AdminLayout>;
