import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, LoaderCircle } from 'lucide-react';
import QRCode from 'react-qr-code';
import { useAuth } from '../AuthContext';
import { fetchAttendancePercentage, fetchAttendanceSummary } from '../attendanceService';
import { getCadetProfile } from '../cadetService';
import type { Attendance, AttendanceSummary, CadetProfileResponse } from '../types';

function getAttendanceDateKey(value?: string | null) {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  const parts = new Intl.DateTimeFormat('en', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'Asia/Manila',
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export default function Profile() {
  const { session } = useAuth();
  const [profile, setProfile] = useState<CadetProfileResponse | null>(null);
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [attendanceSummary, setAttendanceSummary] = useState<AttendanceSummary | null>(null);
  const [globalSummary, setGlobalSummary] = useState<AttendanceSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attendanceLoaded, setAttendanceLoaded] = useState(false);
  const [attendanceStatusFilter, setAttendanceStatusFilter] = useState('');
  const [attendanceDateFilter, setAttendanceDateFilter] = useState('');

  const loadData = useCallback(async () => {
    if (session?.role === 'admin') {
      setProfile(null);
      setAttendance([]);
      setAttendanceSummary(null);
      setGlobalSummary(null);
      setAttendanceLoaded(false);
      setError('');
      setLoading(false);
      return;
    }

    if (!session?.userId) {
      setProfile(null);
      setAttendance([]);
      setAttendanceSummary(null);
      setAttendanceLoaded(false);
      setError('Unable to load attendance records: the authenticated user ID is unavailable.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');

    try {
      const profileData = await getCadetProfile(session.userId);
      setProfile(profileData);
      setAttendance(Array.isArray(profileData.attendanceHistory) ? profileData.attendanceHistory : []);
      setAttendanceLoaded(true);

      const summaryData = await fetchAttendanceSummary();
      setGlobalSummary(summaryData);

      const cadetId = profileData.cadet?.id ?? session?.cadetId ?? session.userId;
      if (cadetId) {
        const percentageData = await fetchAttendancePercentage(cadetId);
        setAttendanceSummary(percentageData);
      }
    } catch (loadError) {
      console.error(loadError);
      setError(loadError instanceof Error ? loadError.message : 'Unable to load profile data.');
    } finally {
      setLoading(false);
    }
  }, [session?.userId, session?.cadetId, session?.role]);

  useEffect(() => {
    void loadData();
    const handleRefresh = () => {
      void loadData();
    };
    window.addEventListener('rotc-data-changed', handleRefresh);
    return () => window.removeEventListener('rotc-data-changed', handleRefresh);
  }, [loadData]);

  const filteredAttendance = useMemo(
    () => attendance
      .filter((record) => {
        const matchesStatus = !attendanceStatusFilter
          || record.status?.trim().toLowerCase() === attendanceStatusFilter.toLowerCase();
        const matchesDate = !attendanceDateFilter
          || getAttendanceDateKey(record.date) === attendanceDateFilter;
        return matchesStatus && matchesDate;
      })
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()),
    [attendance, attendanceDateFilter, attendanceStatusFilter],
  );

  if (!session) {
    return <div className="text-center py-8">Loading...</div>;
  }

  const attendanceRate =
    attendanceSummary?.attendancePercentage ??
    attendanceSummary?.percentage ??
    (attendance.length > 0 ? Math.round((attendance.filter((r) => r.status === 'Present').length / attendance.length) * 100) : 0);

  const downloadQr = () => {
    const qrId = profile?.cadet?.qrCodeId ?? null;
    if (!qrId) return;

    const svg = document.getElementById('cadet-qr-svg') as SVGSVGElement | null;
    if (!svg) return;

    const exportedSvg = svg.cloneNode(true) as SVGSVGElement;
    const viewBox = svg.viewBox.baseVal;
    if (!viewBox.width || !viewBox.height) return;

    const padding = Math.max(viewBox.width, viewBox.height) * 0.2;
    const exportViewBox = {
      x: viewBox.x - padding,
      y: viewBox.y - padding,
      width: viewBox.width + padding * 2,
      height: viewBox.height + padding * 2,
    };
    exportedSvg.setAttribute('viewBox', `${exportViewBox.x} ${exportViewBox.y} ${exportViewBox.width} ${exportViewBox.height}`);
    exportedSvg.setAttribute('width', '512');
    exportedSvg.setAttribute('height', '512');

    const background = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    background.setAttribute('x', String(exportViewBox.x));
    background.setAttribute('y', String(exportViewBox.y));
    background.setAttribute('width', String(exportViewBox.width));
    background.setAttribute('height', String(exportViewBox.height));
    background.setAttribute('fill', '#fff');
    exportedSvg.insertBefore(background, exportedSvg.firstChild);

    const serializer = new XMLSerializer();
    const source = serializer.serializeToString(exportedSvg);
    const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = `${profile?.cadet?.fullName || 'cadet'}-qr.svg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const formatDate = (iso?: string | null) => {
    if (!iso) return { dateStr: '—', timeStr: '—' };
    const d = new Date(iso);
    if (Number.isNaN(d.getTime()) || d.getFullYear() === 1) {
      return { dateStr: '—', timeStr: '—' };
    }
    return {
      dateStr: new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila' }).format(d),
      timeStr: new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: 'numeric', hour12: true, timeZone: 'Asia/Manila' }).format(d),
    };
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">My Profile</h1>
        <p className="mt-1 text-sm text-slate-500">View your information and generated QR code.</p>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <AlertCircle size={14} /> <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <LoaderCircle className="animate-spin text-slate-400" size={24} />
        </div>
      ) : (
        <>
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <div>
                  <p className="text-sm text-slate-500">Full name</p>
                  <p className="text-lg font-semibold text-slate-900">{profile?.cadet?.fullName ?? session.name}</p>
                </div>
                <div className="mt-4">
                  <p className="text-sm text-slate-500">Username</p>
                  <p className="text-lg font-semibold text-slate-900">{session.username}</p>
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div>
                    <p className="text-sm text-slate-500">Student Number</p>
                    <p className="text-lg font-semibold text-slate-900">{profile?.cadet?.studentNumber ?? '—'}</p>
                  </div>
                  <div>
                    <p className="text-sm text-slate-500">Year Level</p>
                    <p className="text-lg font-semibold text-slate-900">{profile?.cadet?.yearLevel ?? '—'}</p>
                  </div>
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div>
                    <p className="text-sm text-slate-500">Course</p>
                    <p className="text-lg font-semibold text-slate-900">{profile?.cadet?.course ?? '—'}</p>
                  </div>
                  <div>
                    <p className="text-sm text-slate-500">Role</p>
                    <p className="text-lg font-semibold text-slate-900 capitalize">{session.role}</p>
                  </div>
                </div>
              </div>

              {session.role === 'cadet' && (
                <div className="flex-shrink-0 rounded-2xl border border-slate-200 bg-slate-50 p-5 text-center">
                  <p className="text-xs font-semibold uppercase tracking-widest text-slate-500 mb-4">My QR Code</p>
                  {profile?.cadet?.qrCodeId ? (
                    <div className="inline-flex items-center justify-center rounded-2xl bg-white p-4">
                      <QRCode id="cadet-qr-svg" value={String(profile.cadet?.qrCodeId)} size={160} />
                    </div>
                  ) : (
                    <p className="text-sm text-slate-500">QR Code not available.</p>
                  )}
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={downloadQr}
                      disabled={!profile?.cadet?.qrCodeId}
                      className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Download QR
                    </button>
                    <button
                      type="button"
                      onClick={() => void loadData()}
                      className="rounded-lg bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-200"
                    >
                      Refresh
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {session.role !== 'admin' && (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <h2 className="text-lg font-semibold text-slate-900">
                  {session.role === 'cadet' ? 'My Attendance Records' : 'Attendance history'}
                </h2>
              {session.role === 'cadet' && (
                <button
                  type="button"
                  onClick={() => void loadData()}
                  disabled={loading}
                  className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Refresh Records
                </button>
                )}
              </div>
            <div className="grid gap-4 sm:grid-cols-3 mb-6">
              <div className="rounded-2xl border border-slate-100 bg-slate-50 p-4">
                <p className="text-xs uppercase text-slate-500">Attendance rate</p>
                <p className="mt-2 text-2xl font-semibold text-slate-900">{attendanceRate}%</p>
              </div>
              <div className="rounded-2xl border border-slate-100 bg-slate-50 p-4">
                <p className="text-xs uppercase text-slate-500">Total records</p>
                <p className="mt-2 text-2xl font-semibold text-slate-900">{attendance.length}</p>
              </div>
              <div className="rounded-2xl border border-slate-100 bg-slate-50 p-4">
                <p className="text-xs uppercase text-slate-500">Present today</p>
                <p className="mt-2 text-2xl font-semibold text-slate-900">{globalSummary?.presentToday ?? 0}</p>
              </div>
            </div>

            {session.role === 'cadet' && (
              <div className="mb-6 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                  <label className="flex flex-col gap-1.5 text-xs font-semibold text-slate-600">
                    Attendance status
                    <select
                      value={attendanceStatusFilter}
                      onChange={(event) => setAttendanceStatusFilter(event.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-700 focus:border-emerald-500 focus:outline-none"
                    >
                      <option value="">All statuses</option>
                      <option value="Present">Present</option>
                      <option value="Absent">Absent</option>
                      <option value="Late">Late</option>
                      <option value="Excused">Excused</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1.5 text-xs font-semibold text-slate-600">
                    Attendance date
                    <input
                      type="date"
                      value={attendanceDateFilter}
                      onChange={(event) => setAttendanceDateFilter(event.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-700 focus:border-emerald-500 focus:outline-none"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setAttendanceStatusFilter('');
                      setAttendanceDateFilter('');
                    }}
                    disabled={!attendanceStatusFilter && !attendanceDateFilter}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Reset Filters
                  </button>
                </div>
                <p className="mt-3 text-xs text-slate-500">
                  Attendance session is not provided by the current API.
                </p>
              </div>
            )}

            {!attendanceLoaded && error ? (
              <p className="text-sm text-slate-500">Attendance records could not be loaded. Please refresh and try again.</p>
            ) : attendance.length === 0 ? (
              <p className="text-sm text-slate-500">No attendance records yet.</p>
            ) : filteredAttendance.length === 0 ? (
              <p className="text-sm text-slate-500">No attendance records match the selected filters.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50">
                    <tr>
                      <th className="px-4 py-2 font-semibold text-slate-700">Date</th>
                      <th className="px-4 py-2 font-semibold text-slate-700">Time In</th>
                      <th className="px-4 py-2 font-semibold text-slate-700">Time Out</th>
                      <th className="px-4 py-2 font-semibold text-slate-700">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAttendance.map((record) => {
                      const fmt = formatDate(record.date);
                      return (
                        <tr key={record.id} className="border-b border-slate-100">
                          <td className="px-4 py-2 text-slate-900">
                            <div>{fmt.dateStr}</div>
                            <div className="text-sm text-slate-500">{fmt.timeStr}</div>
                          </td>
                          <td className="px-4 py-2 text-slate-900">
                            {record.timeIn ? formatDate(record.timeIn).timeStr : '—'}
                          </td>
                          <td className="px-4 py-2 text-slate-900">
                            {record.timeOut ? formatDate(record.timeOut).timeStr : '—'}
                          </td>
                          <td className="px-4 py-2">
                            <span className={`rounded-full px-2 py-1 text-xs font-semibold ${record.status === 'Present' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                              {record.status || '—'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
