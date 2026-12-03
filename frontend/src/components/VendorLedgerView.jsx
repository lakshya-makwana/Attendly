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
import {buildVendorLedgerData} from '../utils/materialReportData';
import {inr, materialColors, qty} from '../utils/materials';
import {formatDateIndian} from '../utils/dateUtils';

export default function VendorLedgerView({data, busy, onExportPdf, onExportExcel, onPrint}) {
  const ledger = buildVendorLedgerData(data);
  const [collapsedSites, setCollapsedSites] = useState({});

  const toggleSite = key => setCollapsedSites(prev => ({...prev, [key]: !prev[key]}));

  return (
    <Stack spacing={2.25}>
      {/* Section A — Vendor details */}
      <Card sx={{p: 2.25}}>
        <Typography sx={{fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', color: materialColors.muted}}>
          ATTENDLY · VENDOR LEDGER
        </Typography>
        <Typography sx={{fontSize: 12, color: materialColors.muted, mt: 0.35, fontVariantNumeric: 'tabular-nums'}}>
          Statement period: <strong style={{color: materialColors.ink}}>{ledger.periodLabel}</strong>
        </Typography>
        <Typography sx={{fontSize: 20, fontWeight: 800, color: materialColors.ink, mt: 1, letterSpacing: '-0.02em'}}>
          {ledger.vendor.name}
        </Typography>
        {(ledger.vendor.phone || ledger.vendor.address || ledger.vendor.gstin) && (
          <Stack spacing={0.25} sx={{mt: 0.75, fontSize: 12.5, color: materialColors.muted}}>
            {ledger.vendor.phone && <div>Contact: <span style={{color: materialColors.ink}}>{ledger.vendor.phone}</span></div>}
            {ledger.vendor.address && <div>Address: <span style={{color: materialColors.ink}}>{ledger.vendor.address}</span></div>}
            {ledger.vendor.gstin && <div>GSTIN: <span style={{color: materialColors.ink}}>{ledger.vendor.gstin}</span></div>}
          </Stack>
        )}

        {/* Section B — Overall financial summary (Total purchases | Paid | Pending for same purchase scope) */}
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            gap: 1,
            mt: 1.75,
            pt: 1.5,
            borderTop: `1px solid ${materialColors.line}`,
          }}
        >
          <Box sx={{minWidth: 0}}>
            <Typography sx={{fontSize: 10, fontWeight: 600, color: materialColors.muted, textTransform: 'uppercase', letterSpacing: '0.05em'}}>
              Total purchases
            </Typography>
            <Typography sx={{fontSize: {xs: 14, sm: 16}, fontWeight: 800, color: materialColors.ink, mt: 0.25, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere'}}>
              {inr(ledger.summary.totalPurchases)}
            </Typography>
          </Box>
          <Box sx={{minWidth: 0}}>
            <Typography sx={{fontSize: 10, fontWeight: 600, color: materialColors.muted, textTransform: 'uppercase', letterSpacing: '0.05em'}}>
              Paid
            </Typography>
            <Typography sx={{fontSize: {xs: 14, sm: 16}, fontWeight: 800, color: materialColors.paid, mt: 0.25, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere'}}>
              {inr(ledger.summary.paid)}
            </Typography>
          </Box>
          <Box sx={{minWidth: 0}}>
            <Typography sx={{fontSize: 10, fontWeight: 600, color: materialColors.muted, textTransform: 'uppercase', letterSpacing: '0.05em'}}>
              Pending
            </Typography>
            <Typography
              sx={{
                fontSize: {xs: 14, sm: 16},
                fontWeight: 800,
                color: ledger.summary.pending > 0 ? materialColors.pending : materialColors.muted,
                mt: 0.25,
                fontVariantNumeric: 'tabular-nums',
                overflowWrap: 'anywhere',
              }}
            >
              {inr(ledger.summary.pending)}
            </Typography>
          </Box>
        </Box>
      </Card>

      {/* Section C — Site-wise purchase tables */}
      {ledger.siteGroups.length === 0 ? (
        <Card sx={{p: 2.25, textAlign: 'center'}}>
          <Typography variant="body2" sx={{color: materialColors.muted}}>
            No purchases recorded for this vendor in {ledger.periodLabel}.
          </Typography>
        </Card>
      ) : (
        <Stack spacing={1.5}>
          {ledger.siteGroups.map(group => {
            const key = String(group.siteId ?? group.siteName);
            const isCollapsed = Boolean(collapsedSites[key]);
            return (
              <Card key={key} sx={{overflow: 'hidden'}}>
                <Box
                  component="button"
                  type="button"
                  onClick={() => toggleSite(key)}
                  sx={{
                    width: '100%',
                    border: 0,
                    bgcolor: '#fafafa',
                    px: 2,
                    py: 1.4,
                    borderBottom: isCollapsed ? 'none' : `1px solid ${materialColors.line}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 1,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <Box sx={{minWidth: 0}}>
                    <Typography sx={{fontSize: 14.5, fontWeight: 800, color: materialColors.ink}}>
                      Site: {group.siteName}
                    </Typography>
                    <Typography sx={{fontSize: 12, color: materialColors.muted, mt: 0.2, fontVariantNumeric: 'tabular-nums'}}>
                      Total {inr(group.purchaseTotal)} · Paid {inr(group.paid)} · Pending {inr(group.pending)}
                    </Typography>
                  </Box>
                  {isCollapsed ? <ExpandMore sx={{color: materialColors.muted, flexShrink: 0}} /> : <ExpandLess sx={{color: materialColors.muted, flexShrink: 0}} />}
                </Box>

                {!isCollapsed && (
                  <>
                    {group.purchases.length > 0 && (
                      <TableContainer>
                        <Table size="small">
                          <TableHead sx={{bgcolor: '#ffffff'}}>
                            <TableRow>
                              <TableCell sx={{display: {xs: 'none', sm: 'table-cell'}, fontWeight: 700, fontSize: 11.5, color: materialColors.muted, px: 1.5}}>
                                Date
                              </TableCell>
                              <TableCell sx={{fontWeight: 700, fontSize: 11.5, color: materialColors.muted, px: {xs: 1.25, sm: 1.5}}}>
                                <Box component="span" sx={{display: {xs: 'inline', sm: 'none'}}}>Date & Material</Box>
                                <Box component="span" sx={{display: {xs: 'none', sm: 'inline'}}}>Material</Box>
                              </TableCell>
                              <TableCell align="right" sx={{fontWeight: 700, fontSize: 11.5, color: materialColors.muted, px: {xs: 1, sm: 1.5}}}>
                                Qty
                              </TableCell>
                              <TableCell align="right" sx={{fontWeight: 700, fontSize: 11.5, color: materialColors.muted, px: {xs: 1, sm: 1.5}}}>
                                Rate
                              </TableCell>
                              <TableCell align="right" sx={{fontWeight: 700, fontSize: 11.5, color: materialColors.muted, px: {xs: 1.25, sm: 1.5}}}>
                                Amount
                              </TableCell>
                            </TableRow>
                          </TableHead>
                          <TableBody>
                            {group.purchases.map(p => {
                              const items = p.items || [];
                              const adj = [];
                              if (Number(p.transport || 0) > 0) adj.push(`Transport ${inr(p.transport)}`);
                              if (Number(p.other || 0) > 0) adj.push(`Other ${inr(p.other)}`);
                              if (Number(p.discount || 0) > 0) adj.push(`Discount −${inr(p.discount)}`);

                              return (
                                <React.Fragment key={p.id}>
                                  {items.map((item, idx) => (
                                    <TableRow key={item.id} sx={{'& td': {borderBottom: `1px solid ${materialColors.subtle}`, py: 1, verticalAlign: 'top'}}}>
                                      <TableCell sx={{display: {xs: 'none', sm: 'table-cell'}, fontSize: 12.5, color: materialColors.muted, whiteSpace: 'nowrap', px: 1.5}}>
                                        {idx === 0 ? formatDateIndian(p.date) : ''}
                                      </TableCell>
                                      <TableCell sx={{px: {xs: 1.25, sm: 1.5}, fontSize: 12.5}}>
                                        {idx === 0 && (
                                          <Box sx={{display: {xs: 'block', sm: 'none'}, fontSize: 10.5, color: materialColors.muted, mb: 0.2}}>
                                            {formatDateIndian(p.date)}
                                          </Box>
                                        )}
                                        <Typography sx={{fontWeight: 600, fontSize: 12.5, color: materialColors.ink, lineHeight: 1.3}}>
                                          {item.category_name}
                                        </Typography>
                                        {idx === 0 && p.invoice && (
                                          <Typography sx={{fontSize: 10.5, color: materialColors.muted}}>
                                            Inv: {p.invoice}
                                          </Typography>
                                        )}
                                      </TableCell>
                                      <TableCell align="right" sx={{fontSize: 12, color: materialColors.muted, whiteSpace: 'nowrap', px: {xs: 1, sm: 1.5}, fontVariantNumeric: 'tabular-nums'}}>
                                        {qty(item.quantity)} {item.unit}
                                      </TableCell>
                                      <TableCell align="right" sx={{fontSize: 12, color: materialColors.muted, whiteSpace: 'nowrap', px: {xs: 1, sm: 1.5}, fontVariantNumeric: 'tabular-nums'}}>
                                        {inr(item.rate, 4)}
                                      </TableCell>
                                      <TableCell align="right" sx={{fontSize: 12.5, fontWeight: 700, color: materialColors.ink, whiteSpace: 'nowrap', px: {xs: 1.25, sm: 1.5}, fontVariantNumeric: 'tabular-nums'}}>
                                        {inr(item.cost)}
                                      </TableCell>
                                    </TableRow>
                                  ))}
                                  {adj.length > 0 && (
                                    <TableRow sx={{'& td': {borderBottom: `1px solid ${materialColors.subtle}`, py: 0.75}}}>
                                      <TableCell sx={{display: {xs: 'none', sm: 'table-cell'}}} />
                                      <TableCell colSpan={3} sx={{fontSize: 11.5, color: materialColors.muted, px: {xs: 1.25, sm: 1.5}}}>
                                        Invoice charges/discount: {adj.join(' · ')}
                                      </TableCell>
                                      <TableCell align="right" sx={{fontSize: 12, fontWeight: 700, px: {xs: 1.25, sm: 1.5}, fontVariantNumeric: 'tabular-nums'}}>
                                        {inr(p.total)}
                                      </TableCell>
                                    </TableRow>
                                  )}
                                </React.Fragment>
                              );
                            })}
                          </TableBody>
                        </Table>
                      </TableContainer>
                    )}

                    {/* Site subtotal footer */}
                    <Box
                      sx={{
                        px: 2,
                        py: 1.25,
                        bgcolor: '#fafafa',
                        borderTop: `1px solid ${materialColors.line}`,
                        display: 'flex',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 1,
                        fontSize: 12.5,
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      <span>
                        Site purchase total: <strong>{inr(group.purchaseTotal)}</strong>
                      </span>
                      <span>
                        Paid: <strong style={{color: materialColors.paid}}>{inr(group.paid)}</strong> · Pending:{' '}
                        <strong style={{color: group.pending > 0 ? materialColors.pending : materialColors.muted}}>{inr(group.pending)}</strong>
                      </span>
                    </Box>

                    {group.openings.length > 0 && (
                      <Box sx={{px: 2, py: 1, borderTop: `1px solid ${materialColors.line}`, bgcolor: '#ffffff'}}>
                        {group.openings.map(o => (
                          <Typography key={o.id} sx={{fontSize: 12, color: materialColors.muted, fontVariantNumeric: 'tabular-nums'}}>
                            Opening balance ({formatDateIndian(o.date)}): <strong style={{color: materialColors.ink}}>{inr(o.total)}</strong> · Paid{' '}
                            {inr(o.paid)} · Pending {inr(o.pending)}
                          </Typography>
                        ))}
                      </Box>
                    )}
                  </>
                )}
              </Card>
            );
          })}
        </Stack>
      )}

      {/* Corrections / cancellations (if any in statement period) */}
      {(ledger.cancelledPurchases.length > 0 || ledger.cancelledOpenings.length > 0) && (
        <Card sx={{p: 2}}>
          <Typography sx={{fontSize: 13, fontWeight: 700, color: materialColors.ink, mb: 0.75}}>
            Corrections & cancellations in period
          </Typography>
          <Stack spacing={0.5}>
            {ledger.cancelledPurchases.map(p => (
              <Typography key={`cp-${p.id}`} sx={{fontSize: 12, color: materialColors.muted, fontVariantNumeric: 'tabular-nums'}}>
                Purchase #{p.id} ({formatDateIndian(p.date)} · {p.site}) — {inr(p.total)} cancelled on {formatDateIndian(p.cancelled_on)} ({p.correction_reason})
              </Typography>
            ))}
            {ledger.cancelledOpenings.map(o => (
              <Typography key={`co-${o.id}`} sx={{fontSize: 12, color: materialColors.muted, fontVariantNumeric: 'tabular-nums'}}>
                Opening balance #{o.id} ({formatDateIndian(o.date)} · {o.site}) — {inr(o.total)} cancelled on {formatDateIndian(o.cancelled_on)} ({o.correction_reason})
              </Typography>
            ))}
          </Stack>
        </Card>
      )}

      {/* Section D — Payment history */}
      <Card sx={{overflow: 'hidden'}}>
        <Box sx={{px: 2, py: 1.5, borderBottom: `1px solid ${materialColors.line}`}}>
          <Typography sx={{fontSize: 15, fontWeight: 700, color: materialColors.ink}}>
            Payment history
          </Typography>
        </Box>
        {ledger.payments.length === 0 ? (
          <Typography variant="body2" sx={{color: materialColors.muted, px: 2, py: 2}}>
            No payments recorded in this period.
          </Typography>
        ) : (
          <>
            <TableContainer>
              <Table size="small">
                <TableHead sx={{bgcolor: '#fafafa'}}>
                  <TableRow>
                    <TableCell sx={{display: {xs: 'none', sm: 'table-cell'}, fontWeight: 700, fontSize: 11.5, color: materialColors.muted, px: 1.5}}>
                      Date
                    </TableCell>
                    <TableCell sx={{fontWeight: 700, fontSize: 11.5, color: materialColors.muted, px: {xs: 1.25, sm: 1.5}}}>
                      Site
                    </TableCell>
                    <TableCell sx={{fontWeight: 700, fontSize: 11.5, color: materialColors.muted, px: {xs: 1, sm: 1.5}}}>
                      Method
                    </TableCell>
                    <TableCell align="right" sx={{fontWeight: 700, fontSize: 11.5, color: materialColors.muted, px: {xs: 1.25, sm: 1.5}}}>
                      Amount
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {ledger.payments.map(p => {
                    const isMultiSite = p.allocations.length > 1;
                    const singleSite = p.allocations[0]?.site || '—';
                    return (
                      <TableRow key={p.id} sx={{'& td': {borderBottom: `1px solid ${materialColors.subtle}`, py: 1, verticalAlign: 'top'}}}>
                        <TableCell sx={{display: {xs: 'none', sm: 'table-cell'}, fontSize: 12.5, color: materialColors.muted, whiteSpace: 'nowrap', px: 1.5}}>
                          {formatDateIndian(p.date)}
                        </TableCell>
                        <TableCell sx={{px: {xs: 1.25, sm: 1.5}, fontSize: 12.5}}>
                          <Box sx={{display: {xs: 'block', sm: 'none'}, fontSize: 10.5, color: materialColors.muted, mb: 0.2}}>
                            {formatDateIndian(p.date)}
                          </Box>
                          {isMultiSite ? (
                            <Stack spacing={0.25}>
                              <Typography sx={{fontSize: 12.5, fontWeight: 600, color: materialColors.ink}}>
                                Multiple sites
                              </Typography>
                              {p.allocations.map(a => (
                                <Typography key={a.id} sx={{fontSize: 11, color: materialColors.muted, fontVariantNumeric: 'tabular-nums'}}>
                                  {a.site || `Site #${a.site_id}`}: {inr(a.amount)}
                                </Typography>
                              ))}
                            </Stack>
                          ) : (
                            <Typography sx={{fontSize: 12.5, fontWeight: 600, color: materialColors.ink}}>
                              {singleSite}
                            </Typography>
                          )}
                          {p.reversed_on && (
                            <Typography sx={{fontSize: 11, color: '#dc2626', mt: 0.3}}>
                              Reversed {formatDateIndian(p.reversed_on)}: {p.correction_reason}
                            </Typography>
                          )}
                        </TableCell>
                        <TableCell sx={{px: {xs: 1, sm: 1.5}, fontSize: 12}}>
                          <Box sx={{fontWeight: 600, color: materialColors.ink}}>{p.method}</Box>
                          {p.reference && <Box sx={{fontSize: 10.5, color: materialColors.muted}}>{p.reference}</Box>}
                        </TableCell>
                        <TableCell align="right" sx={{fontSize: 12.5, fontWeight: 700, whiteSpace: 'nowrap', px: {xs: 1.25, sm: 1.5}, fontVariantNumeric: 'tabular-nums'}}>
                          {inr(p.total)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  <TableRow sx={{bgcolor: '#fafafa'}}>
                    <TableCell sx={{display: {xs: 'none', sm: 'table-cell'}}} />
                    <TableCell colSpan={2} sx={{fontWeight: 700, fontSize: 13, px: {xs: 1.25, sm: 1.5}}}>
                      Total payments (net)
                    </TableCell>
                    <TableCell align="right" sx={{fontWeight: 800, fontSize: 13.5, px: {xs: 1.25, sm: 1.5}, fontVariantNumeric: 'tabular-nums'}}>
                      {inr(ledger.totalPaymentsNet)}
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </TableContainer>
          </>
        )}
      </Card>

      {/* Section E — Final statement reconciliation */}
      <Card sx={{p: 2.25}}>
        <Typography sx={{fontSize: 15, fontWeight: 700, color: materialColors.ink, mb: 1.25}}>
          Final statement
        </Typography>
        <Stack spacing={0.9} sx={{fontSize: 13}}>
          <Box sx={{display: 'flex', justifyContent: 'space-between', gap: 2}}>
            <span style={{color: materialColors.muted}}>Opening outstanding balance</span>
            <strong style={{fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap'}}>{inr(ledger.reconciliation.openingOutstanding)}</strong>
          </Box>
          {ledger.reconciliation.openingAddedNet !== 0 && (
            <Box sx={{display: 'flex', justifyContent: 'space-between', gap: 2}}>
              <span style={{color: materialColors.muted}}>Opening balances added (net)</span>
              <strong style={{fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap'}}>{inr(ledger.reconciliation.openingAddedNet)}</strong>
            </Box>
          )}
          <Box sx={{display: 'flex', justifyContent: 'space-between', gap: 2}}>
            <span style={{color: materialColors.muted}}>Purchases during period (net)</span>
            <strong style={{fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap'}}>{inr(ledger.reconciliation.purchasesNet)}</strong>
          </Box>
          <Box sx={{display: 'flex', justifyContent: 'space-between', gap: 2}}>
            <span style={{color: materialColors.muted}}>Payments during period (net)</span>
            <strong style={{fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap'}}>−{inr(ledger.reconciliation.paymentsNet)}</strong>
          </Box>
          <Divider sx={{borderColor: materialColors.line}} />
          <Box sx={{display: 'flex', justifyContent: 'space-between', gap: 2, fontSize: 15}}>
            <strong>Closing outstanding balance ({formatDateIndian(ledger.end)})</strong>
            <strong style={{fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap'}}>
              {inr(ledger.reconciliation.closingOutstanding)}
            </strong>
          </Box>
          <Box sx={{display: 'flex', justifyContent: 'space-between', gap: 2, fontSize: 12.5, pt: 0.25}}>
            <span style={{color: materialColors.muted}}>Current outstanding balance (today)</span>
            <strong
              style={{
                color: ledger.reconciliation.currentOutstanding > 0 ? materialColors.pending : materialColors.ink,
                fontVariantNumeric: 'tabular-nums',
                whiteSpace: 'nowrap',
              }}
            >
              {inr(ledger.reconciliation.currentOutstanding)}
            </strong>
          </Box>
        </Stack>
      </Card>

      {/* Section F — Export actions */}
      <Box sx={{display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 1}}>
        <Button variant="contained" disabled={busy} onClick={onExportPdf}>PDF</Button>
        <Button variant="outlined" disabled={busy} onClick={onExportExcel}>Excel</Button>
        <Button variant="outlined" disabled={busy} onClick={onPrint}>Print</Button>
      </Box>
    </Stack>
  );
}

