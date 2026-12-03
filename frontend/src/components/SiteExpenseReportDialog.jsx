import React, {useCallback, useEffect, useState} from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import Close from '@mui/icons-material/Close';
import ExpandMore from '@mui/icons-material/ExpandMore';
import ExpandLess from '@mui/icons-material/ExpandLess';
import api from '../api/client';
import {buildSiteExpenseReportData} from '../utils/materialReportData';
import {errorMessage, inr, materialColors, qty} from '../utils/materials';
import {formatDateIndian} from '../utils/dateUtils';
import {exportSiteReportPdf} from '../utils/pdfExport';
import {exportSiteReportExcel} from '../utils/excelExport';
import {generateSiteReportHtml, openPrintableDocument} from '../utils/printableDocument';

export default function SiteExpenseReportDialog({
  open,
  onClose,
  site,
  periodStart,
  periodEnd,
  periodLabel,
  monthName,
  year,
  onOpenVendorLedger,
  onNotify,
}) {
  const [materialReport, setMaterialReport] = useState(null);
  const [loadingMaterials, setLoadingMaterials] = useState(false);
  const [materialError, setMaterialError] = useState('');
  const [exportBusy, setExportBusy] = useState('');
  const [showWorkers, setShowWorkers] = useState(true);
  const [showPurchaseDetails, setShowPurchaseDetails] = useState(false);

  const loadSiteMaterials = useCallback(async () => {
    if (!open || !site?.site_id || !periodStart || !periodEnd) return;
    setLoadingMaterials(true);
    setMaterialError('');
    try {
      const res = await api.get('/materials/reports', {
        params: {start: periodStart, end: periodEnd, site_id: site.site_id},
      });
      setMaterialReport(res.data);
    } catch (err) {
      setMaterialError(errorMessage(err));
    } finally {
      setLoadingMaterials(false);
    }
  }, [open, site?.site_id, periodStart, periodEnd]);

  useEffect(() => {
    if (!open) {
      setMaterialReport(null);
      setMaterialError('');
      setShowPurchaseDetails(false);
      return;
    }
    loadSiteMaterials();
  }, [open, loadSiteMaterials]);

  if (!site) return null;

  const report = buildSiteExpenseReportData({
    site,
    materialReport,
    monthName,
    year,
    periodLabel,
  });

  const handleExport = async format => {
    if (exportBusy) return;
    setExportBusy(format);
    try {
      if (format === 'pdf') {
        await exportSiteReportPdf({site, monthName, year, materialReport, periodLabel});
        onNotify?.({message: `PDF ready for ${report.siteName}.`, severity: 'success'});
      } else if (format === 'excel') {
        await exportSiteReportExcel({site, monthName, year, materialReport, periodLabel});
        onNotify?.({message: `Excel ready for ${report.siteName}.`, severity: 'success'});
      } else if (format === 'print') {
        const html = generateSiteReportHtml({site, monthName, year, materialReport, periodLabel});
        const res = await openPrintableDocument({
          title: `Site Expense Report — ${report.siteName} (${report.period})`,
          filename: `Site_Expense_Report_${report.siteName.replace(/\s+/g, '_')}.html`,
          contentHtml: html,
        });
        if (!res.success) {
          onNotify?.({message: 'Unable to open the printable report window.', severity: 'error'});
        }
      }
    } catch {
      onNotify?.({message: 'Could not generate report. Please try again.', severity: 'error'});
    } finally {
      setExportBusy('');
    }
  };

  return (
    <Dialog
      open={open}
      onClose={exportBusy ? undefined : onClose}
      maxWidth="sm"
      fullWidth
      sx={{'& .MuiDialog-container': {alignItems: {xs: 'flex-end', sm: 'center'}}, '& .MuiBackdrop-root': {backdropFilter: 'blur(3px)'}}}
      slotProps={{
        paper: {
          sx: {
            m: {xs: 0, sm: 2},
            width: {xs: '100%', sm: 'calc(100% - 32px)'},
            maxHeight: 'calc(100dvh - max(20px, env(safe-area-inset-top)))',
            borderRadius: {xs: '20px 20px 0 0', sm: '16px'},
            bgcolor: '#faf9f6',
            border: `1px solid ${materialColors.line}`,
            overflow: 'hidden',
          },
        },
      }}
    >
      {/* Section A — Report header */}
      <DialogTitle
        sx={{
          bgcolor: '#ffffff',
          borderBottom: `1px solid ${materialColors.line}`,
          px: 2.5,
          py: 1.75,
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 1.5,
        }}
      >
        <Box sx={{minWidth: 0}}>
          <Typography sx={{fontSize: 11, fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase', color: materialColors.muted}}>
            Site Expense Report · {report.period}
          </Typography>
          <Typography sx={{fontSize: 18, fontWeight: 800, color: materialColors.ink, lineHeight: 1.25, mt: 0.25}}>
            {report.siteName}
          </Typography>
          {report.address && (
            <Typography sx={{fontSize: 12, color: materialColors.muted, mt: 0.25}}>
              {report.address}
            </Typography>
          )}
        </Box>
        <IconButton aria-label="Close" onClick={onClose} size="small" sx={{mt: -0.25}}>
          <Close sx={{fontSize: 20}} />
        </IconButton>
      </DialogTitle>

      <DialogContent sx={{p: 2.5, overflowY: 'auto', overscrollBehavior: 'contain'}}>
        <Stack spacing={2.25}>
          {/* Section B — Financial summary */}
          <Box sx={{bgcolor: '#ffffff', color: materialColors.ink, border: `1px solid ${materialColors.line}`, borderRadius: '16px', p: 2.25}}>
            <Typography sx={{fontSize: 11, fontWeight: 600, color: materialColors.muted, textTransform: 'uppercase', letterSpacing: '0.06em'}}>
              Total site cost
            </Typography>
            <Typography sx={{color: materialColors.ink, fontSize: {xs: 26, sm: 28}, fontWeight: 800, letterSpacing: '-0.03em', mt: 0.5, fontVariantNumeric: 'tabular-nums'}}>
              {inr(report.totalSiteCost)}
            </Typography>
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 2,
                mt: 1.75,
                pt: 1.5,
                borderTop: `1px solid ${materialColors.line}`,
              }}
            >
              <Box>
                <Typography sx={{fontSize: 11, color: materialColors.muted}}>Labour expenses</Typography>
                <Typography sx={{color: materialColors.ink, fontSize: 15, fontWeight: 700, mt: 0.25, fontVariantNumeric: 'tabular-nums'}}>
                  {inr(report.labourExpense)}
                </Typography>
              </Box>
              <Box>
                <Typography sx={{fontSize: 11, color: materialColors.muted}}>Material expenses</Typography>
                <Typography sx={{color: materialColors.ink, fontSize: 15, fontWeight: 700, mt: 0.25, fontVariantNumeric: 'tabular-nums'}}>
                  {inr(report.materialExpense)}
                </Typography>
              </Box>
            </Box>
          </Box>

          {/* Section C — Labour expenses */}
          <Box sx={{bgcolor: '#ffffff', border: `1px solid ${materialColors.line}`, borderRadius: '14px', overflow: 'hidden'}}>
            <Box
              component="button"
              type="button"
              onClick={() => setShowWorkers(v => !v)}
              sx={{
                width: '100%',
                border: 0,
                bgcolor: 'transparent',
                px: 2,
                py: 1.5,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 1.5,
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <Box>
                <Typography sx={{fontSize: 14, fontWeight: 700, color: materialColors.ink}}>
                  Labour expenses
                </Typography>
                <Typography sx={{fontSize: 12, color: materialColors.muted, mt: 0.2, fontVariantNumeric: 'tabular-nums'}}>
                  {report.workerCount} workers · {report.totalUnits.toFixed(1)} work units · {inr(report.labourExpense)}
                </Typography>
              </Box>
              {showWorkers ? <ExpandLess sx={{color: materialColors.muted}} /> : <ExpandMore sx={{color: materialColors.muted}} />}
            </Box>

            {showWorkers && (
              <Box sx={{borderTop: `1px solid ${materialColors.line}`}}>
                {report.workers.length === 0 ? (
                  <Typography sx={{fontSize: 13, color: materialColors.muted, px: 2, py: 2}}>
                    No labour attendance logged for this period.
                  </Typography>
                ) : (
                  <TableContainer>
                    <Table size="small">
                      <TableHead sx={{bgcolor: '#fafafa'}}>
                        <TableRow>
                          <TableCell sx={{fontWeight: 700, fontSize: 11.5, color: materialColors.muted}}>Worker</TableCell>
                          <TableCell align="right" sx={{fontWeight: 700, fontSize: 11.5, color: materialColors.muted}}>Units</TableCell>
                          <TableCell align="right" sx={{fontWeight: 700, fontSize: 11.5, color: materialColors.muted}}>Rate</TableCell>
                          <TableCell align="right" sx={{fontWeight: 700, fontSize: 11.5, color: materialColors.muted}}>Total</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {report.workers.map(w => {
                          const hasMulti = w.wage_breakdown && w.wage_breakdown.length > 1;
                          return (
                            <TableRow key={w.worker_id} sx={{'& td': {borderBottom: `1px solid ${materialColors.subtle}`, py: 1}}}>
                              <TableCell sx={{fontWeight: 600, fontSize: 13, color: materialColors.ink}}>{w.worker_name}</TableCell>
                              <TableCell align="right" sx={{fontSize: 13, fontVariantNumeric: 'tabular-nums'}}>
                                {parseFloat(w.work_units || 0).toFixed(1)}
                              </TableCell>
                              <TableCell align="right" sx={{fontSize: 12.5, color: materialColors.muted, fontVariantNumeric: 'tabular-nums'}}>
                                {hasMulti ? (
                                  <Box>
                                    <Box sx={{fontWeight: 600, color: materialColors.ink}}>Multiple</Box>
                                    {w.wage_breakdown.map((b, i) => (
                                      <Box key={i} sx={{fontSize: 11}}>
                                        {parseFloat(b.work_units).toFixed(1)} @ {inr(b.rate)}
                                      </Box>
                                    ))}
                                  </Box>
                                ) : (
                                  inr(w.daily_wage)
                                )}
                              </TableCell>
                              <TableCell align="right" sx={{fontWeight: 700, fontSize: 13, color: materialColors.ink, fontVariantNumeric: 'tabular-nums'}}>
                                {inr(w.labour_expense)}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                        <TableRow sx={{bgcolor: '#fafafa'}}>
                          <TableCell sx={{fontWeight: 700, fontSize: 13}}>Labour subtotal</TableCell>
                          <TableCell align="right" sx={{fontWeight: 700, fontSize: 13, fontVariantNumeric: 'tabular-nums'}}>
                            {report.totalUnits.toFixed(1)}
                          </TableCell>
                          <TableCell />
                          <TableCell align="right" sx={{fontWeight: 800, fontSize: 13.5, fontVariantNumeric: 'tabular-nums'}}>
                            {inr(report.labourExpense)}
                          </TableCell>
                        </TableRow>
                      </TableBody>
                    </Table>
                  </TableContainer>
                )}
              </Box>
            )}
          </Box>

          {/* Section D — Material expenses */}
          <Box sx={{bgcolor: '#ffffff', border: `1px solid ${materialColors.line}`, borderRadius: '14px', overflow: 'hidden'}}>
            <Box sx={{px: 2, py: 1.5, borderBottom: `1px solid ${materialColors.line}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1}}>
              <Box>
                <Typography sx={{fontSize: 14, fontWeight: 700, color: materialColors.ink}}>
                  Material expenses
                </Typography>
                <Typography sx={{fontSize: 12, color: materialColors.muted, mt: 0.2, fontVariantNumeric: 'tabular-nums'}}>
                  Total {inr(report.materialExpense)}
                </Typography>
              </Box>
              {loadingMaterials && <CircularProgress size={18} sx={{color: materialColors.ink}} />}
            </Box>

            {materialError ? (
              <Alert
                severity="error"
                sx={{m: 1.5}}
                action={<Button size="small" onClick={loadSiteMaterials}>Retry</Button>}
              >
                {materialError}
              </Alert>
            ) : loadingMaterials && !materialReport ? (
              <Box sx={{py: 3, display: 'flex', justifyContent: 'center'}}>
                <CircularProgress size={22} sx={{color: materialColors.ink}} />
              </Box>
            ) : report.materialSummary.length === 0 && report.charges.priorCancellationsTotal === 0 ? (
              <Typography sx={{fontSize: 13, color: materialColors.muted, px: 2, py: 2}}>
                No material purchases recorded in this period.
              </Typography>
            ) : (
              <>
                <TableContainer>
                  <Table size="small">
                    <TableHead sx={{bgcolor: '#fafafa'}}>
                      <TableRow>
                        <TableCell sx={{fontWeight: 700, fontSize: 11.5, color: materialColors.muted}}>Material</TableCell>
                        <TableCell align="right" sx={{fontWeight: 700, fontSize: 11.5, color: materialColors.muted}}>Quantity</TableCell>
                        <TableCell align="right" sx={{fontWeight: 700, fontSize: 11.5, color: materialColors.muted}}>Amount</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {report.materialSummary.map(m => (
                        <TableRow key={`${m.category_id}-${m.unit}`} sx={{'& td': {borderBottom: `1px solid ${materialColors.subtle}`, py: 1}}}>
                          <TableCell sx={{fontWeight: 600, fontSize: 13, color: materialColors.ink}}>{m.category_name}</TableCell>
                          <TableCell align="right" sx={{fontSize: 13, color: materialColors.muted, fontVariantNumeric: 'tabular-nums'}}>
                            {qty(m.quantity)} {m.unit}
                          </TableCell>
                          <TableCell align="right" sx={{fontWeight: 700, fontSize: 13, fontVariantNumeric: 'tabular-nums'}}>
                            {inr(m.amount)}
                          </TableCell>
                        </TableRow>
                      ))}
                      {(report.charges.transport > 0 || report.charges.other > 0 || report.charges.discount > 0 || report.charges.priorCancellationsTotal !== 0) && (
                        <>
                          <TableRow>
                            <TableCell sx={{fontSize: 12.5, color: materialColors.muted}}>Items subtotal</TableCell>
                            <TableCell />
                            <TableCell align="right" sx={{fontSize: 12.5, fontWeight: 600, fontVariantNumeric: 'tabular-nums'}}>
                              {inr(report.itemsSubtotal)}
                            </TableCell>
                          </TableRow>
                          {report.charges.transport > 0 && (
                            <TableRow>
                              <TableCell sx={{fontSize: 12.5, color: materialColors.muted}}>Transport charges</TableCell>
                              <TableCell />
                              <TableCell align="right" sx={{fontSize: 12.5, fontVariantNumeric: 'tabular-nums'}}>
                                {inr(report.charges.transport)}
                              </TableCell>
                            </TableRow>
                          )}
                          {report.charges.other > 0 && (
                            <TableRow>
                              <TableCell sx={{fontSize: 12.5, color: materialColors.muted}}>Additional charges</TableCell>
                              <TableCell />
                              <TableCell align="right" sx={{fontSize: 12.5, fontVariantNumeric: 'tabular-nums'}}>
                                {inr(report.charges.other)}
                              </TableCell>
                            </TableRow>
                          )}
                          {report.charges.discount > 0 && (
                            <TableRow>
                              <TableCell sx={{fontSize: 12.5, color: materialColors.muted}}>Discount</TableCell>
                              <TableCell />
                              <TableCell align="right" sx={{fontSize: 12.5, fontVariantNumeric: 'tabular-nums'}}>
                                −{inr(report.charges.discount)}
                              </TableCell>
                            </TableRow>
                          )}
                          {report.charges.priorCancellationsTotal !== 0 && (
                            <TableRow>
                              <TableCell sx={{fontSize: 12.5, color: materialColors.muted}}>Prior purchase cancellations</TableCell>
                              <TableCell />
                              <TableCell align="right" sx={{fontSize: 12.5, fontVariantNumeric: 'tabular-nums'}}>
                                {inr(report.charges.priorCancellationsTotal)}
                              </TableCell>
                            </TableRow>
                          )}
                        </>
                      )}
                      <TableRow sx={{bgcolor: '#fafafa'}}>
                        <TableCell sx={{fontWeight: 700, fontSize: 13}}>Total</TableCell>
                        <TableCell />
                        <TableCell align="right" sx={{fontWeight: 800, fontSize: 13.5, fontVariantNumeric: 'tabular-nums'}}>
                          {inr(report.materialExpense)}
                        </TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </TableContainer>

                {report.activePurchases.length > 0 && (
                  <Box sx={{borderTop: `1px solid ${materialColors.line}`}}>
                    <Button
                      fullWidth
                      variant="text"
                      size="small"
                      endIcon={showPurchaseDetails ? <ExpandLess /> : <ExpandMore />}
                      onClick={() => setShowPurchaseDetails(v => !v)}
                      sx={{justifyContent: 'space-between', px: 2, py: 1, color: materialColors.ink, fontSize: 12.5, fontWeight: 600, borderRadius: 0}}
                    >
                      Purchase details ({report.activePurchases.length})
                    </Button>
                    {showPurchaseDetails && (
                      <Stack spacing={1} sx={{px: 2, pb: 2, pt: 0.5}}>
                        {report.activePurchases.map(p => (
                          <Box key={p.id} sx={{p: 1.25, borderRadius: '10px', bgcolor: '#fafafa', border: `1px solid ${materialColors.line}`}}>
                            <Box sx={{display: 'flex', justifyContent: 'space-between', gap: 1}}>
                              <Typography sx={{fontSize: 12, fontWeight: 700, color: materialColors.ink}}>
                                {formatDateIndian(p.date)} · {p.vendor}
                              </Typography>
                              <Typography sx={{fontSize: 12.5, fontWeight: 700, fontVariantNumeric: 'tabular-nums'}}>
                                {inr(p.total)}
                              </Typography>
                            </Box>
                            {p.invoice && (
                              <Typography sx={{fontSize: 11, color: materialColors.muted}}>Invoice: {p.invoice}</Typography>
                            )}
                            <Stack spacing={0.25} sx={{mt: 0.5}}>
                              {(p.items || []).map(item => (
                                <Box key={item.id} sx={{display: 'flex', justifyContent: 'space-between', gap: 1, fontSize: 12}}>
                                  <span style={{color: '#3f3f46'}}>
                                    {item.category_name} — {qty(item.quantity)} {item.unit} × {inr(item.rate, 4)}
                                  </span>
                                  <strong style={{fontVariantNumeric: 'tabular-nums'}}>{inr(item.cost)}</strong>
                                </Box>
                              ))}
                            </Stack>
                            {(Number(p.transport || 0) > 0 || Number(p.other || 0) > 0 || Number(p.discount || 0) > 0) && (
                              <Typography sx={{fontSize: 11, color: materialColors.muted, mt: 0.4, fontVariantNumeric: 'tabular-nums'}}>
                                {[
                                  Number(p.transport || 0) > 0 ? `Transport ${inr(p.transport)}` : '',
                                  Number(p.other || 0) > 0 ? `Other ${inr(p.other)}` : '',
                                  Number(p.discount || 0) > 0 ? `Discount −${inr(p.discount)}` : '',
                                ].filter(Boolean).join(' · ')}
                              </Typography>
                            )}
                          </Box>
                        ))}
                      </Stack>
                    )}
                  </Box>
                )}
              </>
            )}
          </Box>

          {/* Section E — Vendor breakdown (only rendered when vendor records exist) */}
          {report.vendors.length > 0 && (
            <Box sx={{bgcolor: '#ffffff', border: `1px solid ${materialColors.line}`, borderRadius: '14px', overflow: 'hidden'}}>
              <Box sx={{px: 2, py: 1.5, borderBottom: `1px solid ${materialColors.line}`}}>
                <Typography sx={{fontSize: 14, fontWeight: 700, color: materialColors.ink}}>
                  Vendor breakdown
                </Typography>
                <Typography sx={{fontSize: 12, color: materialColors.muted, mt: 0.2}}>
                  Selected period expenses vs all-history unpaid dues
                </Typography>
              </Box>
              <Stack divider={<Divider sx={{borderColor: materialColors.subtle}} />}>
                {report.vendors.map(v => (
                  <Box key={v.vendor_id} sx={{px: 2, py: 1.5}}>
                    <Box sx={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1}}>
                      <Typography sx={{fontSize: 13.5, fontWeight: 700, color: materialColors.ink}}>
                        {v.vendor_name}
                      </Typography>
                      {onOpenVendorLedger && (
                        <Button
                          size="small"
                          variant="text"
                          sx={{minHeight: 28, px: 1, fontSize: 12, color: materialColors.muted}}
                          onClick={() => onOpenVendorLedger(v.vendor_id)}
                        >
                          Ledger →
                        </Button>
                      )}
                    </Box>
                    <Box sx={{display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 1, mt: 1}}>
                      <Box>
                        <Typography sx={{fontSize: 10, color: materialColors.muted, textTransform: 'uppercase'}}>Period expense</Typography>
                        <Typography sx={{fontSize: 13, fontWeight: 700, fontVariantNumeric: 'tabular-nums'}}>{inr(v.material_expenses)}</Typography>
                      </Box>
                      <Box>
                        <Typography sx={{fontSize: 10, color: materialColors.muted, textTransform: 'uppercase'}}>Paid (period)</Typography>
                        <Typography sx={{fontSize: 13, fontWeight: 700, color: materialColors.paid, fontVariantNumeric: 'tabular-nums'}}>{inr(v.paid)}</Typography>
                      </Box>
                      <Box>
                        <Typography sx={{fontSize: 10, color: materialColors.muted, textTransform: 'uppercase'}}>Pending (period)</Typography>
                        <Typography sx={{fontSize: 13, fontWeight: 700, color: v.pending > 0 ? materialColors.pending : materialColors.muted, fontVariantNumeric: 'tabular-nums'}}>
                          {inr(v.pending)}
                        </Typography>
                      </Box>
                    </Box>
                    <Typography sx={{fontSize: 11.5, color: materialColors.muted, mt: 0.75, fontVariantNumeric: 'tabular-nums'}}>
                      Current site vendor dues (all history):{' '}
                      <Box component="strong" sx={{color: v.current_vendor_dues > 0 ? materialColors.pending : materialColors.ink}}>
                        {inr(v.current_vendor_dues)}
                      </Box>
                    </Typography>
                  </Box>
                ))}
              </Stack>
            </Box>
          )}

          {/* Section F — Final report summary */}
          <Box sx={{bgcolor: '#ffffff', border: `1px solid ${materialColors.line}`, borderRadius: '14px', p: 2}}>
            <Typography sx={{fontSize: 13, fontWeight: 700, color: materialColors.ink, mb: 1.25}}>
              Final report summary
            </Typography>
            <Stack spacing={0.85}>
              <Box sx={{display: 'flex', justifyContent: 'space-between', fontSize: 13}}>
                <span style={{color: materialColors.muted}}>Labour expenses</span>
                <strong style={{fontVariantNumeric: 'tabular-nums'}}>{inr(report.labourExpense)}</strong>
              </Box>
              <Box sx={{display: 'flex', justifyContent: 'space-between', fontSize: 13}}>
                <span style={{color: materialColors.muted}}>Material expenses</span>
                <strong style={{fontVariantNumeric: 'tabular-nums'}}>{inr(report.materialExpense)}</strong>
              </Box>
              <Divider sx={{borderColor: materialColors.line}} />
              <Box sx={{display: 'flex', justifyContent: 'space-between', fontSize: 14.5}}>
                <strong>Total site cost</strong>
                <strong style={{fontVariantNumeric: 'tabular-nums'}}>{inr(report.totalSiteCost)}</strong>
              </Box>
              <Divider sx={{borderColor: materialColors.line}} />
              <Box sx={{display: 'flex', justifyContent: 'space-between', fontSize: 12.5}}>
                <span style={{color: materialColors.muted}}>Vendor payments made (period)</span>
                <span style={{fontWeight: 600, fontVariantNumeric: 'tabular-nums'}}>{inr(report.materialPayments)}</span>
              </Box>
              <Box sx={{display: 'flex', justifyContent: 'space-between', fontSize: 12.5}}>
                <span style={{color: materialColors.muted}}>Outstanding vendor dues (all history)</span>
                <strong style={{color: report.currentVendorDues > 0 ? materialColors.pending : materialColors.ink, fontVariantNumeric: 'tabular-nums'}}>
                  {inr(report.currentVendorDues)}
                </strong>
              </Box>
            </Stack>
          </Box>
        </Stack>
      </DialogContent>

      {/* Section G — Export actions */}
      <DialogActions
        sx={{
          bgcolor: '#ffffff',
          borderTop: `1px solid ${materialColors.line}`,
          px: 2.5,
          py: 1.5,
          pb: 'max(16px, env(safe-area-inset-bottom))',
          display: 'grid',
          gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
          gap: 1,
        }}
      >
        <Button
          variant="contained"
          disabled={Boolean(exportBusy) || loadingMaterials}
          onClick={() => handleExport('pdf')}
          sx={{bgcolor: '#000000', color: '#ffffff', borderRadius: '10px', minHeight: 42, fontWeight: 700, '&:hover': {bgcolor: '#27272a'}}}
        >
          {exportBusy === 'pdf' ? 'PDF…' : 'PDF'}
        </Button>
        <Button
          variant="outlined"
          disabled={Boolean(exportBusy) || loadingMaterials}
          onClick={() => handleExport('excel')}
          sx={{borderColor: materialColors.line, color: materialColors.ink, borderRadius: '10px', minHeight: 42, fontWeight: 600}}
        >
          {exportBusy === 'excel' ? 'Excel…' : 'Excel'}
        </Button>
        <Button
          variant="outlined"
          disabled={Boolean(exportBusy) || loadingMaterials}
          onClick={() => handleExport('print')}
          sx={{borderColor: materialColors.line, color: materialColors.ink, borderRadius: '10px', minHeight: 42, fontWeight: 600}}
        >
          {exportBusy === 'print' ? 'Print…' : 'Print'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
