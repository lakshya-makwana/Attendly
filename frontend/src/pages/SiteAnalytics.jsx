import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Box,
  Typography,
  Card,
  Button,
  IconButton,
  Select,
  MenuItem,
  FormControl,
  CircularProgress,
  Alert,
  Snackbar,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions
} from '@mui/material';
import {
  ChevronLeft as PrevIcon,
  ChevronRight as NextIcon,
  LocationCityOutlined as SitesIcon,
  FileDownloadOutlined as ExportIcon
} from '@mui/icons-material';
import api from '../api/client';
import { usePrint } from '../utils/usePrint';
import { generateSiteReportHtml } from '../utils/printableDocument';
import { exportSiteReportPdf } from '../utils/pdfExport';
import { exportSiteReportExcel } from '../utils/excelExport';
import ExportFormatModal from '../components/ExportFormatModal';
import { formatCurrency } from '../utils/formatters';
import { inr } from '../utils/materials';

const SiteAnalytics = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const currentDate = new Date();

  const initialYear = parseInt(searchParams.get('year')) || currentDate.getFullYear();
  const initialMonth = parseInt(searchParams.get('month')) || currentDate.getMonth() + 1;

  const [selectedYear, setSelectedYear] = useState(initialYear);
  const [selectedMonth, setSelectedMonth] = useState(initialMonth);
  const [analyticsData, setAnalyticsData] = useState(null);
  const [loading, setLoading] = useState(true);

  // Detail Modal for a specific site
  const [selectedSite, setSelectedSite] = useState(null);
  const [detailModalOpen, setDetailModalOpen] = useState(false);

  // Export format selection modal state
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportingFormat, setExportingFormat] = useState(null);

  const [snackbar, setSnackbar] = useState({ open: false, message: '', severity: 'success' });
  const { triggerPrint, cleanup: cleanupPrint } = usePrint({
    onNotification: useCallback((notice) => setSnackbar({ open: true, ...notice }), [])
  });

  // Manage body classes for clean printing of the site report modal
  useEffect(() => {
    if (detailModalOpen) {
      document.body.classList.add('site-report-open', 'printing-site-report', 'print-modal-open');
    } else {
      document.body.classList.remove('site-report-open', 'printing-site-report', 'print-modal-open');
    }
    return () => {
      document.body.classList.remove('site-report-open', 'printing-site-report', 'print-modal-open');
    };
  }, [detailModalOpen]);

  const handleCloseDetailModal = useCallback(() => {
    cleanupPrint();
    setDetailModalOpen(false);
  }, [cleanupPrint]);

  const getSiteReportHtml = useCallback(() => {
    if (!selectedSite) return '';
    const mName = analyticsData?.month_name || 'Selected Month';
    return generateSiteReportHtml({
      site: selectedSite,
      monthName: mName,
      year: selectedYear
    });
  }, [selectedSite, analyticsData, selectedYear]);

  const handlePrintSiteReport = useCallback(() => {
    if (!selectedSite) return;
    const mName = analyticsData?.month_name || 'Selected Month';
    const sName = selectedSite.site_name || 'Site';
    triggerPrint({
      printClasses: ['site-report-open', 'printing-site-report', 'print-modal-open'],
      getDocumentHtml: getSiteReportHtml,
      documentTitle: `Site Labour Report — ${sName} (${mName} ${selectedYear})`,
      documentFilename: `Site_Report_${sName.replace(/\s+/g, '_')}_${mName.replace(/\s+/g, '_')}_${selectedYear}.html`
    });
  }, [selectedSite, analyticsData, selectedYear, triggerPrint, getSiteReportHtml]);


  // Handle format choice from ExportFormatModal
  const handleSelectExportFormat = useCallback(async (format) => {
    if (isExporting || !selectedSite) return;
    setIsExporting(true);
    setExportingFormat(format);
    const mName = analyticsData?.month_name || monthNames[selectedMonth - 1];

    try {
      if (format === 'pdf') {
        await exportSiteReportPdf({
          site: selectedSite,
          monthName: mName,
          year: selectedYear
        });
      } else if (format === 'excel') {
        await exportSiteReportExcel({
          site: selectedSite,
          monthName: mName,
          year: selectedYear
        });
      }
      setSnackbar({
        open: true,
        message: `${format.toUpperCase()} ready for ${selectedSite.site_name}.`,
        severity: 'success'
      });
      setExportModalOpen(false);
    } catch (err) {
      console.error('Export error:', err);
      setSnackbar({
        open: true,
        message: 'Could not generate document. Please try again.',
        severity: 'error'
      });
    } finally {
      setIsExporting(false);
      setExportingFormat(null);
    }
  }, [isExporting, selectedSite, analyticsData, selectedMonth, selectedYear]);

  const handleDirectPrintFromModal = useCallback(() => {
    setExportModalOpen(false);
    handlePrintSiteReport();
  }, [handlePrintSiteReport]);

  const fetchAnalytics = async (year, month) => {
    try {
      setLoading(true);
      const res = await api.get(`/sites/analytics?year=${year}&month=${month}`);
      setAnalyticsData(res.data);
    } catch {
      setSnackbar({ open: true, message: 'Failed to load site analytics.', severity: 'error' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAnalytics(selectedYear, selectedMonth);
  }, [selectedYear, selectedMonth]);

  const handlePrevMonth = () => {
    if (selectedMonth === 1) {
      setSelectedMonth(12);
      setSelectedYear((y) => y - 1);
    } else {
      setSelectedMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (selectedMonth === 12) {
      setSelectedMonth(1);
      setSelectedYear((y) => y + 1);
    } else {
      setSelectedMonth((m) => m + 1);
    }
  };

  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  const handleOpenDetail = (site) => {
    setSelectedSite(site);
    setDetailModalOpen(true);
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, maxWidth: 1200, width: '100%', mx: 'auto', pb: { xs: 4, sm: 6 } }}>
      {/* Page Header */}
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1.5, pt: 0.5 }}>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography sx={{ fontWeight: 800, fontSize: { xs: '1.35rem', sm: '1.5rem' }, color: '#09090b', letterSpacing: '-0.02em', lineHeight: 1.2 }}>
            Site Analytics
          </Typography>
          <Typography sx={{ color: '#71717a', fontSize: '0.75rem', fontWeight: 500, mt: 0.25 }}>
            Monthly workforce deployment and expenses by location
          </Typography>
        </Box>

        <Button
          variant="outlined"
          onClick={() => navigate('/sites')}
          startIcon={<SitesIcon sx={{ fontSize: 16 }} />}
          sx={{
            color: '#09090b',
            borderColor: '#e4e4e7',
            fontSize: '0.775rem',
            fontWeight: 600,
            borderRadius: 2,
            bgcolor: '#ffffff',
            minHeight: 38,
            px: 2,
            touchAction: 'manipulation',
            transition: 'all 0.12s ease-out',
            '&:hover': { bgcolor: '#f4f4f5', borderColor: '#d4d4d8' },
            '&:active': { transform: 'scale(0.97)' }
          }}
        >
          Manage Sites
        </Button>
      </Box>

      {/* Month & Year Capsule */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          px: { xs: 1.5, sm: 2 },
          py: 0.85,
          bgcolor: '#ffffff',
          borderRadius: 3,
          border: '1px solid #e4e4e7',
          boxShadow: '0 1px 2px rgba(0,0,0,0.02)'
        }}
      >
        <IconButton
          onClick={handlePrevMonth}
          disabled={loading}
          size="small"
          aria-label="Previous Month"
          sx={{
            color: '#71717a',
            width: 36,
            height: 36,
            touchAction: 'manipulation',
            '&:hover': { color: '#09090b', bgcolor: '#f4f4f5' },
            '&.Mui-disabled': { color: '#d4d4d8' }
          }}
        >
          <PrevIcon sx={{ fontSize: 20 }} />
        </IconButton>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <FormControl size="small" variant="standard">
            <Select
              disableUnderline
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              sx={{
                fontWeight: 700,
                fontSize: { xs: '0.875rem', sm: '0.95rem' },
                color: '#09090b',
                '& .MuiSelect-select': { py: 0.25 }
              }}
            >
              {monthNames.map((name, i) => (
                <MenuItem key={i + 1} value={i + 1} sx={{ fontSize: '0.8125rem' }}>
                  {name}
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          <FormControl size="small" variant="standard">
            <Select
              disableUnderline
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              sx={{
                fontWeight: 700,
                fontSize: { xs: '0.875rem', sm: '0.95rem' },
                color: '#09090b',
                '& .MuiSelect-select': { py: 0.25 }
              }}
            >
              {[2024, 2025, 2026, 2027].map((y) => (
                <MenuItem key={y} value={y} sx={{ fontSize: '0.8125rem' }}>
                  {y}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        </Box>

        <IconButton
          onClick={handleNextMonth}
          disabled={loading}
          size="small"
          aria-label="Next Month"
          sx={{
            color: '#71717a',
            width: 36,
            height: 36,
            touchAction: 'manipulation',
            '&:hover': { color: '#09090b', bgcolor: '#f4f4f5' },
            '&.Mui-disabled': { color: '#d4d4d8' }
          }}
        >
          <NextIcon sx={{ fontSize: 20 }} />
        </IconButton>
      </Box>

      {/* 4 Summary Metrics Panel */}
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: 'repeat(2, 1fr)', sm: 'repeat(4, 1fr)' },
          gap: { xs: 1.25, sm: 1.5 }
        }}
      >
        <Card
          elevation={0}
          sx={{
            p: { xs: 1.5, sm: 2 },
            borderRadius: '12px',
            border: '1px solid #e4e4e7',
            bgcolor: '#ffffff',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between'
          }}
        >
          <Typography sx={{ color: '#71717a', fontSize: '0.6875rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.03em' }}>
            Active Sites
          </Typography>
          <Typography sx={{ fontWeight: 800, fontSize: { xs: '1.25rem', sm: '1.4rem' }, color: '#09090b', mt: 0.5, fontVariantNumeric: 'tabular-nums', lineHeight: 1.2 }}>
            {analyticsData?.total_sites_used || 0}
          </Typography>
          <Typography sx={{ color: '#a1a1aa', fontSize: '0.6875rem', mt: 0.25 }}>
            With labour logged
          </Typography>
        </Card>

        <Card
          elevation={0}
          sx={{
            p: { xs: 1.5, sm: 2 },
            borderRadius: '12px',
            border: '1px solid #e4e4e7',
            bgcolor: '#ffffff',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between'
          }}
        >
          <Typography sx={{ color: '#71717a', fontSize: '0.6875rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.03em' }}>
            Unique Workers
          </Typography>
          <Typography sx={{ fontWeight: 800, fontSize: { xs: '1.25rem', sm: '1.4rem' }, color: '#09090b', mt: 0.5, fontVariantNumeric: 'tabular-nums', lineHeight: 1.2 }}>
            {analyticsData?.total_unique_workers || 0}
          </Typography>
          <Typography sx={{ color: '#a1a1aa', fontSize: '0.6875rem', mt: 0.25 }}>
            Deployed this month
          </Typography>
        </Card>

        <Card
          elevation={0}
          sx={{
            p: { xs: 1.5, sm: 2 },
            borderRadius: '12px',
            border: '1px solid #e4e4e7',
            bgcolor: '#ffffff',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between'
          }}
        >
          <Typography sx={{ color: '#71717a', fontSize: '0.6875rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.03em' }}>
            Total Units
          </Typography>
          <Typography sx={{ fontWeight: 800, fontSize: { xs: '1.25rem', sm: '1.4rem' }, color: '#09090b', mt: 0.5, fontVariantNumeric: 'tabular-nums', lineHeight: 1.2 }}>
            {parseFloat(analyticsData?.total_work_units || 0).toFixed(1)}
          </Typography>
          <Typography sx={{ color: '#a1a1aa', fontSize: '0.6875rem', mt: 0.25 }}>
            Total man-days
          </Typography>
        </Card>

        {/* Total Expense with warm orange accent card */}
        <Card
          elevation={0}
          sx={{
            p: { xs: 1.5, sm: 2 },
            borderRadius: '12px',
            border: '1px solid #fed7aa',
            bgcolor: '#fff7ed',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between'
          }}
        >
          <Typography sx={{ color: '#c2410c', fontSize: '0.6875rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.03em' }}>
            Total Expense
          </Typography>
          <Typography sx={{ fontWeight: 800, fontSize: { xs: '1.25rem', sm: '1.4rem' }, color: '#ea580c', mt: 0.5, fontVariantNumeric: 'tabular-nums', lineHeight: 1.2 }}>
            {formatCurrency(analyticsData?.total_labour_expense)}
          </Typography>
          <Typography sx={{ color: '#9a3412', fontSize: '0.6875rem', mt: 0.25, fontWeight: 600 }}>
            Monthly wage cost
          </Typography>
        </Card>
      </Box>

      {analyticsData && <Card sx={{p:2}}>
        <Typography fontWeight={700}>Materials & combined site expenses</Typography>
        <Typography variant="body2">Selected month materials: {inr(analyticsData.material_expenses)}</Typography>
        <Typography variant="body2">Labour + materials: {inr(analyticsData.combined_expenses)}</Typography>
        <Typography variant="body2">Material payments in month: {inr(analyticsData.material_payments)}</Typography>
        <Typography variant="body2">Current vendor dues · all history: {inr(analyticsData.current_vendor_dues)}</Typography>
      </Card>}
      {/* Sites Breakdown Cards Stream */}
      {loading ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
          <CircularProgress size={30} sx={{ color: '#ea580c' }} />
        </Box>
      ) : !analyticsData || analyticsData.sites.length === 0 ? (
        <Alert
          severity="info"
          sx={{
            borderRadius: 2.5,
            bgcolor: '#ffffff',
            color: '#09090b',
            border: '1px solid #e4e4e7',
            fontSize: '0.8125rem'
          }}
        >
          No work sites configured.
        </Alert>
      ) : (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(2, 1fr)' }, gap: 1.5 }}>
          {analyticsData.sites.map((site) => (
            <Card
              key={site.site_id}
              elevation={0}
              sx={{
                borderRadius: '12px',
                border: '1px solid #e4e4e7',
                bgcolor: '#ffffff',
                p: { xs: 1.75, sm: 2 },
                opacity: site.is_active ? 1 : 0.68,
                transition: 'border-color 0.14s ease-out, box-shadow 0.14s ease-out',
                '&:hover': {
                  borderColor: '#d4d4d8',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.04)'
                }
              }}
            >
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 1.5, mb: 1.5 }}>
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography
                    title={site.site_name}
                    sx={{
                      fontWeight: 700,
                      fontSize: '0.9375rem',
                      color: '#09090b',
                      lineHeight: 1.25,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    {site.site_name}
                  </Typography>
                  {site.address && (
                    <Typography
                      title={site.address}
                      sx={{
                        color: '#71717a',
                        fontSize: '0.75rem',
                        mt: 0.25,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      {site.address}
                    </Typography>
                  )}
                </Box>

                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => handleOpenDetail(site)}
                  sx={{
                    fontSize: '0.75rem',
                    px: 1.5,
                    py: 0.5,
                    minHeight: 34,
                    borderRadius: 2,
                    borderColor: '#e4e4e7',
                    color: '#09090b',
                    fontWeight: 600,
                    touchAction: 'manipulation',
                    transition: 'all 0.12s ease-out',
                    flexShrink: 0,
                    '&:hover': { bgcolor: '#f4f4f5', borderColor: '#d4d4d8' },
                    '&:active': { transform: 'scale(0.97)' }
                  }}
                >
                  View Report
                </Button>
              </Box>

              <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1, pt: 1.25, borderTop: '1px solid #f4f4f5' }}>
                <Box>
                  <Typography sx={{ color: '#71717a', fontSize: '0.6875rem', fontWeight: 600 }}>
                    Workers
                  </Typography>
                  <Typography sx={{ fontWeight: 800, fontSize: '1.05rem', color: '#09090b', mt: 0.25, fontVariantNumeric: 'tabular-nums' }}>
                    {site.unique_worker_count}
                  </Typography>
                </Box>

                <Box>
                  <Typography sx={{ color: '#71717a', fontSize: '0.6875rem', fontWeight: 600 }}>
                    Units
                  </Typography>
                  <Typography sx={{ fontWeight: 800, fontSize: '1.05rem', color: '#09090b', mt: 0.25, fontVariantNumeric: 'tabular-nums' }}>
                    {parseFloat(site.total_work_units).toFixed(1)}
                  </Typography>
                </Box>

                <Box sx={{ textAlign: 'right' }}>
                  <Typography sx={{ color: '#71717a', fontSize: '0.6875rem', fontWeight: 600 }}>
                    Labour Cost
                  </Typography>
                  <Typography sx={{ fontWeight: 800, fontSize: '1.05rem', color: '#ea580c', mt: 0.25, fontVariantNumeric: 'tabular-nums' }}>
                    {formatCurrency(site.total_labour_expense)}
                  </Typography>
                </Box>
              </Box>
              <Box sx={{borderTop:'1px solid #e4e4e7',pt:1.5,mt:1.5}}>
                <Typography variant="body2" sx={{fontVariantNumeric:'tabular-nums'}}>Materials {inr(site.material_expenses)} · Combined {inr(site.combined_expenses)}</Typography>
                <Typography variant="body2" sx={{fontVariantNumeric:'tabular-nums'}}>Material payments {inr(site.material_payments)}</Typography>
                <Typography variant="body2" sx={{fontVariantNumeric:'tabular-nums'}}>Current vendor dues · all history {inr(site.current_vendor_dues)}</Typography>
                <Box sx={{display:'flex',gap:1,flexWrap:'wrap',mt:1.25}}>
                  <Button size="small" variant="outlined" onClick={e=>{e.stopPropagation();navigate(`/materials?site_id=${site.site_id}&period=${selectedYear}-${String(selectedMonth).padStart(2,'0')}`);}}>View material purchases</Button>
                  <Button size="small" variant="outlined" onClick={e=>{e.stopPropagation();navigate(`/materials/report?site_id=${site.site_id}&period=${selectedYear}-${String(selectedMonth).padStart(2,'0')}`);}}>Export combined expense report</Button>
                </Box>
              </Box>
            </Card>
          ))}
        </Box>
      )}

      {/* Detailed Site Labour Report Modal */}
      <Dialog
        open={detailModalOpen}
        onClose={handleCloseDetailModal}
        maxWidth="sm"
        fullWidth
        className="site-report-dialog printable-dialog"
        slotProps={{
          paper: {
            className: 'site-report-paper printable-paper',
            sx: {
              borderRadius: 3,
              p: 1,
              border: '1px solid #e4e4e7',
              boxShadow: '0 16px 32px rgba(0,0,0,0.08)'
            }
          }
        }}
      >
        <DialogTitle
          className="printable-title"
          sx={{
            fontWeight: 700,
            fontSize: '1.05rem',
            color: '#09090b',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center'
          }}
        >
          <span>{selectedSite?.site_name} — Site Report</span>
          <Typography sx={{ fontSize: '0.75rem', fontWeight: 600, color: '#71717a' }}>
            Attendly
          </Typography>
        </DialogTitle>
        <DialogContent className="site-report-content printable-content">
          {selectedSite && (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
              <Card sx={{p:2}}><Typography fontWeight={700}>Material expenses {inr(selectedSite.material_expenses)}</Typography>
                <Typography>Combined labour + materials {inr(selectedSite.combined_expenses)}</Typography>
                <Typography>Material payments in period {inr(selectedSite.material_payments)}</Typography>
                <Typography>Current outstanding · all history {inr(selectedSite.current_vendor_dues)}</Typography>
                <Typography fontWeight={700} sx={{mt:1}}>Categories · item costs before charges / discount</Typography>
                {selectedSite.material_categories?.map(c=><Typography key={c.id} variant="body2">{c.name}: {inr(c.amount)}</Typography>)}
                <Typography fontWeight={700} sx={{mt:1}}>Vendors · incurred expenses</Typography>
                {selectedSite.material_vendors?.map(v=><Typography key={v.id} variant="body2">{v.name}: {inr(v.amount)}</Typography>)}
                <Typography fontWeight={700} sx={{mt:1}}>Outstanding vendors · all history</Typography>
                <Box sx={{display:'flex',gap:1,flexWrap:'wrap',mt:0.75}}>
                  {selectedSite.outstanding_vendors?.map(v=><Button key={v.id} size="small" variant="outlined" onClick={()=>navigate(`/materials/vendors/${v.id}?site_id=${selectedSite.site_id}`)}>{v.name}: {inr(v.amount)}</Button>)}
                </Box>
              </Card>
              <Box className="site-report-section printable-section" sx={{ p: 1.5, bgcolor: '#fff7ed', borderRadius: 2, border: '1px solid #fed7aa' }}>
                <Typography sx={{ color: '#c2410c', fontSize: '0.75rem', fontWeight: 700 }}>
                  Billing Month: {analyticsData?.month_name}
                </Typography>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 1, flexWrap: 'wrap', gap: 1 }}>
                  <Typography sx={{ fontSize: '0.8125rem', fontVariantNumeric: 'tabular-nums' }}>
                    <span style={{ color: '#71717a' }}>Workers:</span> <strong style={{ color: '#09090b' }}>{selectedSite.unique_worker_count}</strong>
                  </Typography>
                  <Typography sx={{ fontSize: '0.8125rem', fontVariantNumeric: 'tabular-nums' }}>
                    <span style={{ color: '#71717a' }}>Work Units:</span> <strong style={{ color: '#09090b' }}>{parseFloat(selectedSite.total_work_units).toFixed(1)}</strong>
                  </Typography>
                  <Typography sx={{ fontSize: '0.8125rem', fontWeight: 800, color: '#ea580c', fontVariantNumeric: 'tabular-nums' }}>
                    <span style={{ color: '#71717a', fontWeight: 500 }}>Total Cost:</span> {formatCurrency(selectedSite.total_labour_expense)}
                  </Typography>
                </Box>
              </Box>

              <Typography sx={{ fontWeight: 700, fontSize: '0.875rem', color: '#09090b' }}>
                Worker Deployment ({selectedSite.workers.length})
              </Typography>

              {selectedSite.workers.length === 0 ? (
                <Typography sx={{ color: '#71717a', textAlign: 'center', py: 3, fontSize: '0.8125rem' }}>
                  No workers logged attendance at this site in {analyticsData?.month_name}.
                </Typography>
              ) : (
                <TableContainer className="site-report-section printable-section" sx={{ border: '1px solid #e4e4e7', borderRadius: 2 }}>
                  <Table size="small">
                    <TableHead sx={{ bgcolor: '#fafafa' }}>
                      <TableRow>
                        <TableCell sx={{ fontWeight: 700, fontSize: '0.75rem', color: '#71717a', borderBottom: '1px solid #e4e4e7' }}>Worker</TableCell>
                        <TableCell align="center" sx={{ fontWeight: 700, fontSize: '0.75rem', color: '#71717a', borderBottom: '1px solid #e4e4e7' }}>Units</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 700, fontSize: '0.75rem', color: '#71717a', borderBottom: '1px solid #e4e4e7' }}>Rate</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 700, fontSize: '0.75rem', color: '#71717a', borderBottom: '1px solid #e4e4e7' }}>Total</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {selectedSite.workers.map((w) => (
                        <TableRow
                          key={w.worker_id}
                          className="printable-row"
                          hover
                          sx={{
                            '&:hover': { bgcolor: '#fafafa' },
                            '& td': { borderBottom: '1px solid #f4f4f5' }
                          }}
                        >
                          <TableCell className="printable-wrap" sx={{ fontWeight: 600, fontSize: '0.8125rem' }}>
                            {w.worker_name}
                          </TableCell>
                          <TableCell align="center" sx={{ fontWeight: 700, fontSize: '0.8125rem', fontVariantNumeric: 'tabular-nums' }}>
                            {parseFloat(w.work_units).toFixed(1)}
                          </TableCell>
                          <TableCell align="right" sx={{ fontSize: '0.8125rem', color: '#71717a', fontVariantNumeric: 'tabular-nums' }}>
                            ₹{parseFloat(w.daily_wage).toFixed(0)}
                          </TableCell>
                          <TableCell align="right" sx={{ fontWeight: 700, fontSize: '0.8125rem', color: '#09090b', fontVariantNumeric: 'tabular-nums' }}>
                            {formatCurrency(w.labour_expense)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </Box>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5, gap: 1, flexWrap: 'wrap' }}>
          <Button
            onClick={handleCloseDetailModal}
            variant="outlined"
            size="small"
            sx={{
              borderRadius: 2,
              borderColor: '#e4e4e7',
              color: '#09090b',
              fontWeight: 600,
              minHeight: 40,
              px: 2
            }}
          >
            Close
          </Button>
          <Button
            variant="contained"
            size="small"
            startIcon={isExporting ? <CircularProgress size={16} color="inherit" /> : <ExportIcon sx={{ fontSize: 16 }} />}
            onClick={() => setExportModalOpen(true)}
            disabled={isExporting}
            sx={{
              borderRadius: 2,
              bgcolor: '#09090b',
              color: '#ffffff',
              fontWeight: 700,
              minHeight: 40,
              px: 2.5,
              touchAction: 'manipulation',
              '&:hover': { bgcolor: '#27272a' },
              '&:active': { transform: 'scale(0.97)' }
            }}
          >
            Export / Print
          </Button>
        </DialogActions>
      </Dialog>

      {/* Export Format Selection Modal */}
      <ExportFormatModal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        onSelectFormat={handleSelectExportFormat}
        onDirectPrint={handleDirectPrintFromModal}
        title="Export Site Labour Report"
        subtitle={selectedSite ? `${selectedSite.site_name} • ${analyticsData?.month_name || 'Billing Month'} ${selectedYear}` : ''}
        isGenerating={isExporting}
        generatingFormat={exportingFormat}
      />

      {/* Toast Feedback */}
      <Snackbar
        open={snackbar.open}
        autoHideDuration={snackbar.actionLabel ? 7000 : 3000}
        onClose={() => setSnackbar((prev) => ({ ...prev, open: false }))}
        anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
      >
        <Alert
          severity={snackbar.severity || 'info'}
          action={
            snackbar.actionLabel ? (
              <Button
                color="inherit"
                size="small"
                onClick={() => {
                  if (snackbar.onAction) snackbar.onAction();
                  setSnackbar((prev) => ({ ...prev, open: false }));
                }}
                sx={{ fontWeight: 700, textTransform: 'none', ml: 1 }}
              >
                {snackbar.actionLabel}
              </Button>
            ) : null
          }
          sx={{
            width: '100%',
            borderRadius: 2,
            fontWeight: 600,
            boxShadow: '0 4px 12px rgba(0,0,0,0.1)'
          }}
        >
          {snackbar.message}
        </Alert>
      </Snackbar>
    </Box>
  );
};

export default SiteAnalytics;
