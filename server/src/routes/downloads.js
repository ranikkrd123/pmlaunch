import { certificatePdf } from '../services/certificates.js';
import { weeklyCsv, weeklyPdf } from '../services/weeklyReports.js';

const attach = (res, name) => res.set({ 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' });
export function sendCertificate(res, certificate) {
  attach(res, `${certificate.certificateNumber}.pdf`);
  certificatePdf(certificate, res.type('application/pdf'));
}
export function sendWeeklyReport(res, report, format) {
  if (format === 'json') return res.json(report);
  attach(res, `weekly-report-${report.weekStart}.${format}`);
  if (format === 'csv') return res.type('text/csv; charset=utf-8').send(weeklyCsv(report));
  return weeklyPdf(report, res.type('application/pdf'));
}
