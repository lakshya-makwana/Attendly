import React, {useState} from 'react';
import {
  Box,
  Button,
  Card,
  Divider,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import ExpandMore from '@mui/icons-material/ExpandMore';
import ExpandLess from '@mui/icons-material/ExpandLess';
import {buildMaterialPurchaseReportData} from '../utils/materialReportData';
import {inr, materialColors, qty} from '../utils/materials';
import {formatDateIndian} from '../utils/dateUtils';

export default function MaterialPurchaseReportView({data, busy, onExportPdf, onExportExcel, onPrint}) {
  const [showAccounting, setShowAccounting] = useState(false);
  const report = buildMaterialPurchaseReportData(data);

  const hasAccountingNotes =
    report.openingBalanceActivity !== 0 ||
    report.charges.priorCancellationsTotal !== 0 ||
    report.cancelledPurchases.length > 0 ||
    report.paymentsMade !== report.paid;

  return (
    <Stack spacing={2.25}>
      {/* Compact White Summary Card */}
      <Box sx={{bgcolor: '#ffffff', color: materialColors.ink, border: `1px solid ${materialColors.line}`, borderRadius: '20px', p: 2.5}}>
        <Typography sx={{fontSize: 12, color: materialColors.muted, fontWeight: 600}}>
          Total purchases · {report.siteName} · {report.vendorName}
        </Typography>
        <Typography sx={{color: materialColors.ink, fontSize: {xs: 28, sm: 30}, fontWeight: 800, letterSpacing: '-0.03em', mt: 0.5, fontVariantNumeric: 'tabular-nums'}}>
          {inr(report.totalPurchases)}
        </Typography>
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 2,
            mt: 2,
            pt: 1.75,
            borderTop: `1px solid ${materialColors.line}`,
          }}
        >
          <Box>
            <Typography sx={{fontSize: 11, color: materialColors.muted}}>Paid against these purchases</Typography>
            <Typography sx={{fontSize: 16, fontWeight: 700, color: materialColors.paid, mt: 0.25, fontVariantNumeric: 'tabular-nums'}}>
              {inr(report.paid)}
            </Typography>
          </Box>
          <Box>
            <Typography sx={{fontSize: 11, color: materialColors.muted}}>Pending on these purchases</Typography>
            <Typography
              sx={{
                fontSize: 16,
                fontWeight: 700,
                color: report.pending > 0 ? materialColors.pending : materialColors.muted,
                mt: 0.25,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {inr(report.pending)}
            </Typography>
          </Box>
        </Box>
      </Box>

      {/* Actual Purchase Details */}
      <Box>
        <Typography variant="h6" sx={{mb: 1.25}}>Purchase details</Typography>
        {report.activePurchases.length === 0 ? (
          <Card sx={{p: 2.5, textAlign: 'center'}}>
            <Typography variant="body2" sx={{color: materialColors.muted}}>
              No material purchases recorded in this date range.
            </Typography>
          </Card>
        ) : (
          <Stack spacing={1.25}>
            {report.activePurchases.map(p => {
              const hasTransport = Number(p.transport || 0) > 0;
              const hasOther = Number(p.other || 0) > 0;
              const hasDiscount = Number(p.discount || 0) > 0;
              const hasAdjustments = hasTransport || hasOther || hasDiscount;
              return (
                <Card key={p.id} sx={{p: 2}}>
                  <Box sx={{display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 1}}>
                    <Box sx={{minWidth: 0}}>
                      <Typography sx={{fontSize: 14, fontWeight: 700, color: materialColors.ink}}>
                        {formatDateIndian(p.date)}
                      </Typography>
                      <Typography sx={{fontSize: 12.5, color: materialColors.muted, mt: 0.2}}>
                        {p.vendor} · {p.site}
                      </Typography>
                    </Box>
                    {p.invoice && (
                      <Box
                        sx={{
                          fontSize: 11,
                          fontWeight: 600,
                          px: 1,
                          py: 0.35,
                          borderRadius: '6px',
                          bgcolor: materialColors.subtle,
                          color: '#3f3f46',
                          flexShrink: 0,
                        }}
                      >
                        {p.invoice}
                      </Box>
                    )}
                  </Box>

                  <Stack spacing={0.6} sx={{mt: 1.25, pt: 1.25, borderTop: `1px solid ${materialColors.line}`}}>
                    {(p.items || []).map(item => (
                      <Box key={item.id} sx={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 1.5}}>
                        <Typography sx={{fontSize: 13, color: materialColors.ink, minWidth: 0}}>
                          <strong>{item.category_name}</strong> — {qty(item.quantity)} {item.unit} × {inr(item.rate, 4)}
                        </Typography>
                        <Typography sx={{fontSize: 13, fontWeight: 700, flexShrink: 0, fontVariantNumeric: 'tabular-nums'}}>
                          {inr(item.cost)}
                        </Typography>
                      </Box>
                    ))}
                    {hasAdjustments && (
                      <Typography sx={{fontSize: 11.5, color: materialColors.muted, pt: 0.25, fontVariantNumeric: 'tabular-nums'}}>
                        {[
                          hasTransport ? `Transport: ${inr(p.transport)}` : '',
                          hasOther ? `Other charges: ${inr(p.other)}` : '',
                          hasDiscount ? `Discount: −${inr(p.discount)}` : '',
                        ].filter(Boolean).join(' · ')}
                      </Typography>
                    )}
                  </Stack>

                  <Box
                    sx={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                      gap: 1,
                      mt: 1.25,
                      pt: 1.25,
                      borderTop: `1px solid ${materialColors.line}`,
                    }}
                  >
                    <Box>
                      <Typography sx={{fontSize: 10, fontWeight: 600, color: materialColors.muted, textTransform: 'uppercase'}}>
                        Purchase total
                      </Typography>
                      <Typography sx={{fontSize: 13.5, fontWeight: 700, fontVariantNumeric: 'tabular-nums'}}>
                        {inr(p.total)}
                      </Typography>
                    </Box>
                    <Box>
                      <Typography sx={{fontSize: 10, fontWeight: 600, color: materialColors.muted, textTransform: 'uppercase'}}>
                        Paid
                      </Typography>
                      <Typography sx={{fontSize: 13.5, fontWeight: 700, color: materialColors.paid, fontVariantNumeric: 'tabular-nums'}}>
                        {inr(p.paid)}
                      </Typography>
                    </Box>
                    <Box>
                      <Typography sx={{fontSize: 10, fontWeight: 600, color: materialColors.muted, textTransform: 'uppercase'}}>
                        Pending
                      </Typography>
                      <Typography
                        sx={{
                          fontSize: 13.5,
                          fontWeight: 700,
                          color: Number(p.pending) > 0 ? materialColors.pending : materialColors.muted,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {inr(p.pending)}
                      </Typography>
                    </Box>
                  </Box>
                </Card>
              );
            })}
          </Stack>
        )}
      </Box>

      {/* Material Breakdown by Compatible Units */}
      {report.materialBreakdown.length > 0 && (
        <Box>
          <Typography variant="h6" sx={{mb: 1.25}}>Material breakdown</Typography>
          <Card sx={{overflow: 'hidden'}}>
            <TableContainer>
              <Table size="small">
                <TableHead sx={{bgcolor: '#fafafa'}}>
                  <TableRow>
                    <TableCell sx={{fontWeight: 700, fontSize: 12, color: materialColors.muted}}>Material</TableCell>
                    <TableCell align="right" sx={{fontWeight: 700, fontSize: 12, color: materialColors.muted}}>Quantity</TableCell>
                    <TableCell align="right" sx={{fontWeight: 700, fontSize: 12, color: materialColors.muted}}>Amount</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {report.materialBreakdown.map(m => (
                    <TableRow key={`${m.category_id}-${m.unit}`} sx={{'& td': {borderBottom: `1px solid ${materialColors.subtle}`, py: 1.1}}}>
                      <TableCell sx={{fontWeight: 600, fontSize: 13}}>{m.category_name}</TableCell>
                      <TableCell align="right" sx={{fontSize: 13, color: materialColors.muted, fontVariantNumeric: 'tabular-nums'}}>
                        {qty(m.quantity)} {m.unit}
                      </TableCell>
                      <TableCell align="right" sx={{fontWeight: 700, fontSize: 13, fontVariantNumeric: 'tabular-nums'}}>
                        {inr(m.amount)}
                      </TableCell>
                    </TableRow>
                  ))}
                  {(report.charges.transport > 0 || report.charges.other > 0 || report.charges.discount > 0) && (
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
                      <TableRow sx={{bgcolor: '#fafafa'}}>
                        <TableCell sx={{fontWeight: 700, fontSize: 13}}>Total purchases</TableCell>
                        <TableCell />
                        <TableCell align="right" sx={{fontWeight: 800, fontSize: 13.5, fontVariantNumeric: 'tabular-nums'}}>
                          {inr(report.totalPurchases)}
                        </TableCell>
                      </TableRow>
                    </>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </Card>
        </Box>
      )}

      {/* Optional Accounting Adjustments Disclosure (only when openings, cancellations, or prior-period cash exists) */}
      {hasAccountingNotes && (
        <Card sx={{overflow: 'hidden'}}>
          <Button
            fullWidth
            variant="text"
            endIcon={showAccounting ? <ExpandLess /> : <ExpandMore />}
            onClick={() => setShowAccounting(v => !v)}
            sx={{justifyContent: 'space-between', px: 2, py: 1.25, color: materialColors.muted, fontSize: 13, fontWeight: 600, borderRadius: 0}}
          >
            Accounting details & adjustments
          </Button>
          {showAccounting && (
            <Box sx={{px: 2, pb: 2, pt: 0.5, borderTop: `1px solid ${materialColors.line}`}}>
              <Stack spacing={0.75} sx={{pt: 1, fontSize: 12.5}}>
                {report.openingBalanceActivity !== 0 && (
                  <Box sx={{display: 'flex', justifyContent: 'space-between'}}>
                    <span style={{color: materialColors.muted}}>Opening balances added in period</span>
                    <strong style={{fontVariantNumeric: 'tabular-nums'}}>{inr(report.openingBalanceActivity)}</strong>
                  </Box>
                )}
                {report.charges.priorCancellationsTotal !== 0 && (
                  <Box sx={{display: 'flex', justifyContent: 'space-between'}}>
                    <span style={{color: materialColors.muted}}>Prior-period purchase cancellations</span>
                    <strong style={{fontVariantNumeric: 'tabular-nums'}}>{inr(report.charges.priorCancellationsTotal)}</strong>
                  </Box>
                )}
                {report.paymentsMade !== report.paid && (
                  <Box sx={{display: 'flex', justifyContent: 'space-between'}}>
                    <span style={{color: materialColors.muted}}>Total cash payments in period (net reversals)</span>
                    <strong style={{fontVariantNumeric: 'tabular-nums'}}>{inr(report.paymentsMade)}</strong>
                  </Box>
                )}
                {report.cancelledPurchases.length > 0 && (
                  <>
                    <Divider sx={{my: 0.5}} />
                    <Typography sx={{fontSize: 12, fontWeight: 700, color: materialColors.ink}}>
                      Cancelled purchases ({report.cancelledPurchases.length})
                    </Typography>
                    {report.cancelledPurchases.map(p => (
                      <Typography key={p.id} sx={{fontSize: 12, color: materialColors.muted}}>
                        {formatDateIndian(p.date)} · {p.vendor} ({p.site}) · {inr(p.total)} — Cancelled {formatDateIndian(p.cancelled_on)} ({p.correction_reason})
                      </Typography>
                    ))}
                  </>
                )}
              </Stack>
            </Box>
          )}
        </Card>
      )}

      {/* Export Actions */}
      <Box sx={{display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 1}}>
        <Button variant="contained" disabled={busy} onClick={onExportPdf}>PDF</Button>
        <Button variant="outlined" disabled={busy} onClick={onExportExcel}>Excel</Button>
        <Button variant="outlined" disabled={busy} onClick={onPrint}>Print</Button>
      </Box>
    </Stack>
  );
}

