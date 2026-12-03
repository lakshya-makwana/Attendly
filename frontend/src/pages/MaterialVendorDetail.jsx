import React, {useCallback, useEffect, useState} from 'react';
import {useNavigate, useLocation, useParams, useSearchParams} from 'react-router-dom';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  Card,
  CardActionArea,
  CircularProgress,
  Stack,
  Typography,
} from '@mui/material';
import ExpandMore from '@mui/icons-material/ExpandMore';
import api from '../api/client';
import {Choice, CorrectionForm, Field, OpeningForm, VendorForm} from '../components/MaterialsForms';
import MaterialPaymentForm from '../components/MaterialPaymentForm';
import MaterialSurface, {MaterialTotals} from '../components/MaterialSurface';
import {errorMessage, inr, materialColors} from '../utils/materials';
import {formatDateIndian} from '../utils/dateUtils';

const formatLedgerItems = (items = []) =>
  items.length === 1
    ? `${Number(items[0].quantity)} ${items[0].unit}`
    : items.map(i => `${i.category_name} ${Number(i.quantity)} ${i.unit}`).join(', ');

function SiteHistory({vendorId, section, filters, onOpening}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [rows, setRows] = useState([]);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [more, setMore] = useState(false);
  const query = JSON.stringify(filters);

  useEffect(() => {
    let alive = true;
    Promise.resolve().then(() => {
      if (alive) {
        setLoading(true);
        setError('');
      }
    });
    api
      .get(`/materials/vendors/${vendorId}/obligations`, {
        params: {...JSON.parse(query), site_id: section.site_id, offset, limit: 30, include_cancelled: true},
      })
      .then(r => {
        if (alive) {
          setRows(r.data);
          setMore(r.data.length === 30);
        }
      })
      .catch(e => {
        if (alive) setError(errorMessage(e));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {alive = false;};
  }, [vendorId, section.site_id, query, offset]);

  return (
    <Stack spacing={0}>
      {error && <Alert severity="error">{error}</Alert>}
      {loading ? (
        <Box sx={{display: 'flex', justifyContent: 'center', py: 2}}>
          <CircularProgress size={22} sx={{color: materialColors.ink}} />
        </Box>
      ) : rows.length ? (
        rows.map(r => (
          <Box key={`${r.kind}-${r.id}`} sx={{borderTop: `1px solid ${materialColors.line}`}}>
            <CardActionArea
              sx={{py: 1.5, px: 0.5}}
              onClick={() =>
                r.kind === 'purchase'
                  ? navigate(`/materials/purchases/${r.id}`, {state: {returnTo: location.pathname + location.search}})
                  : !r.cancelled_on && onOpening(r)
              }
            >
              <Box sx={{display: 'flex', justifyContent: 'space-between', gap: 2}}>
                <Box sx={{minWidth: 0}}>
                  <Typography sx={{fontWeight: 600, fontSize: 13.5, color: materialColors.ink}}>
                    {r.kind === 'opening' ? 'Opening balance' : r.items.map(i => i.category_name).join(', ')}
                  </Typography>
                  <Typography sx={{fontSize: 11.5, color: materialColors.muted, mt: 0.4}}>
                    {formatDateIndian(r.date)}
                    {r.kind === 'purchase' ? ` · ${formatLedgerItems(r.items)}` : ''}
                    {r.invoice ? ` · ${r.invoice}` : ''}
                  </Typography>
                </Box>
                <Box sx={{textAlign: 'right', flexShrink: 0}}>
                  <Typography sx={{fontWeight: 700, fontSize: 13.5, color: materialColors.ink, fontVariantNumeric: 'tabular-nums'}}>
                    {inr(r.total)}
                  </Typography>
                  <Typography
                    sx={{
                      fontSize: 11.5,
                      fontWeight: 600,
                      mt: 0.4,
                      fontVariantNumeric: 'tabular-nums',
                      color: r.cancelled_on
                        ? materialColors.muted
                        : Number(r.pending)
                          ? materialColors.pending
                          : materialColors.paid,
                    }}
                  >
                    {r.cancelled_on ? 'Cancelled' : Number(r.pending) ? `Due ${inr(r.pending)}` : 'Paid'}
                  </Typography>
                </Box>
              </Box>
              {r.cancelled_on && (
                <Typography variant="caption" sx={{color: materialColors.muted, display: 'block', mt: 0.4}}>
                  {formatDateIndian(r.cancelled_on)} · {r.correction_reason}
                </Typography>
              )}
            </CardActionArea>
          </Box>
        ))
      ) : (
        <Typography variant="body2" sx={{color: materialColors.muted, py: 1}}>
          No entries in this period.
        </Typography>
      )}
      {(offset > 0 || more) && (
        <Stack direction="row" sx={{pt: 1.5, justifyContent: 'space-between'}}>
          <Button variant="outlined" size="small" disabled={!offset || loading} onClick={() => setOffset(n => Math.max(0, n - 30))}>
            Previous
          </Button>
          <Button variant="outlined" size="small" disabled={!more || loading} onClick={() => setOffset(n => n + 30)}>
            Next
          </Button>
        </Stack>
      )}
    </Stack>
  );
}

export default function MaterialVendorDetail() {
  const {id} = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [sites, setSites] = useState([]);
  const [error, setError] = useState('');
  const [modal, setModal] = useState('');
  const [opening, setOpening] = useState(null);
  const [payment, setPayment] = useState(null);
  const [payments, setPayments] = useState(null);
  const [paymentOffset, setPaymentOffset] = useState(0);
  const [version, setVersion] = useState(0);
  const [expanded, setExpanded] = useState(null);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const [v, s] = await Promise.all([api.get(`/materials/vendors/${id}`), api.get('/sites')]);
      setData(v.data);
      setExpanded(old => old ?? v.data.sites[0]?.site_id ?? null);
      setSites(s.data);
      setError('');
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [id]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) load();
    });
    return () => {active = false;};
  }, [load]);

  const query = params.toString();
  const filters = {};
  for (const key of ['start', 'end', 'status']) if (params.get(key)) filters[key] = params.get(key);
  if (params.get('period') && !filters.start && !filters.end) {
    const [y, m] = params.get('period').split('-').map(Number);
    filters.start = `${y}-${String(m).padStart(2, '0')}-01`;
    filters.end = `${y}-${String(m).padStart(2, '0')}-${new Date(y, m, 0).getDate()}`;
  }

  const filter = (k, v) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    if (k === 'period') {
      p.delete('start');
      p.delete('end');
    }
    if (k === 'start' || k === 'end') p.delete('period');
    setParams(p);
    setPaymentOffset(0);
  };

  const paymentQuery = JSON.stringify({...filters, status: undefined, site_id: params.get('site_id') || undefined});
  useEffect(() => {
    let alive = true;
    api
      .get(`/materials/vendors/${id}/payments`, {params: {...JSON.parse(paymentQuery), offset: paymentOffset, limit: 30}})
      .then(r => {
        if (alive) setPayments(r.data);
      })
      .catch(e => {
        if (alive) setError(errorMessage(e));
      });
    return () => {alive = false;};
  }, [id, paymentQuery, paymentOffset, version]);

  const saved = async () => {
    setModal('');
    setNotice('Saved successfully.');
    setVersion(n => n + 1);
    await load();
  };

  return (
    <MaterialSurface>
      <Button
        variant="text"
        sx={{alignSelf: 'start', color: '#52525b', px: 1, ml: -1, minHeight: 36}}
        onClick={() => navigate(location.state?.returnTo?.startsWith('/materials') ? location.state.returnTo : '/materials?tab=vendors')}
      >
        ← Vendors
      </Button>

      {error && <Alert severity="error" action={<Button size="small" onClick={load}>Retry</Button>}>{error}</Alert>}
      {notice && <Alert severity="success" onClose={() => setNotice('')}>{notice}</Alert>}

      {!data && !error ? (
        <Box sx={{display: 'flex', justifyContent: 'center', py: 3}}>
          <CircularProgress size={24} sx={{color: materialColors.ink}} />
        </Box>
      ) : data && (
        <>
          <Typography variant="h5">{data.name}</Typography>

          <MaterialTotals label="Total purchased" total={data.summary.purchases}>
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 2,
                borderTop: `1px solid ${materialColors.line}`,
                mt: 2.25,
                pt: 1.75,
              }}
            >
              {[
                ['Paid', data.summary.payments, materialColors.paid],
                ['Amount due', data.summary.outstanding, Number(data.summary.outstanding) > 0 ? materialColors.pending : materialColors.muted],
              ].map(([label, value, color]) => (
                <Box key={label} sx={{minWidth: 0}}>
                  <Typography sx={{fontSize: 10, fontWeight: 600, color: materialColors.muted, textTransform: 'uppercase', letterSpacing: '0.06em', mb: 0.5}}>
                    {label}
                  </Typography>
                  <Typography sx={{fontSize: 19, fontWeight: 700, color, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere'}}>
                    {inr(value)}
                  </Typography>
                </Box>
              ))}
            </Box>
          </MaterialTotals>

          <Button fullWidth variant="contained" onClick={() => setModal('payment')}>Record vendor payment</Button>

          <Box component="details">
            <Typography component="summary" sx={{fontSize: 13, fontWeight: 600, color: materialColors.muted, cursor: 'pointer', py: 0.5}}>
              Vendor details & actions
            </Typography>
            <Stack spacing={1.25} sx={{pt: 1.25}}>
              <Typography variant="body2" sx={{color: materialColors.muted}}>
                {data.is_active ? 'Active' : 'Inactive'} · {data.summary.sites || 0} sites · Opening balances{' '}
                {inr(Number(data.summary.obligations || 0) - Number(data.summary.purchases || 0))}
              </Typography>
              {data.phone && (
                <Typography component="a" href={`tel:${data.phone}`} sx={{color: materialColors.ink, fontSize: 14, fontWeight: 600}}>
                  {data.phone}
                </Typography>
              )}
              {data.address && <Typography variant="body2">{data.address}</Typography>}
              {data.gstin && <Typography variant="body2">GSTIN: {data.gstin}</Typography>}
              {data.notes && <Typography variant="body2" sx={{whiteSpace: 'pre-wrap', overflowWrap: 'anywhere'}}>{data.notes}</Typography>}
              <Box sx={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25}}>
                <Button variant="outlined" onClick={() => setModal('vendor')}>Edit vendor</Button>
                <Button variant="outlined" onClick={() => {setOpening(null); setModal('opening');}}>Add existing dues</Button>
              </Box>
            </Stack>
          </Box>

          <Box component="details">
            <Typography component="summary" sx={{fontSize: 13, fontWeight: 600, color: materialColors.muted, cursor: 'pointer', py: 0.5}}>
              Filter history
            </Typography>
            <Stack spacing={1.75} sx={{pt: 1.25}}>
              <Choice label="Site" all="All sites" rows={sites} value={params.get('site_id') || ''} onChange={v => filter('site_id', v)} />
              <Field label="Month and year (optional)" type="month" value={params.get('period') || ''} onChange={v => filter('period', v)} slotProps={{inputLabel: {shrink: true}}} />
              <Box sx={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5}}>
                <Field label="From date" type="date" value={params.get('start') || ''} onChange={v => filter('start', v)} slotProps={{inputLabel: {shrink: true}}} />
                <Field label="To date" type="date" value={params.get('end') || ''} onChange={v => filter('end', v)} slotProps={{inputLabel: {shrink: true}}} />
              </Box>
              <Choice label="Payment status" all="All statuses" rows={['Paid', 'Pending', 'Partially paid']} value={params.get('status') || ''} onChange={v => filter('status', v)} />
            </Stack>
          </Box>

          <Typography sx={{fontSize: 11, fontWeight: 700, color: materialColors.muted, letterSpacing: '0.07em'}}>
            SITE-WISE MATERIALS · CURRENT DUES
          </Typography>
          {!data.sites.length && <Typography variant="body2" sx={{color: materialColors.muted}}>No purchases or opening balances yet.</Typography>}

          <Stack spacing={1.25}>
            {data.sites
              .filter(s => !params.get('site_id') || s.site_id === Number(params.get('site_id')))
              .map(s => (
                <Accordion
                  key={s.site_id}
                  expanded={expanded === s.site_id}
                  onChange={(_, v) => setExpanded(v ? s.site_id : null)}
                  disableGutters
                >
                  <AccordionSummary expandIcon={<ExpandMore />}>
                    <Box>
                      <Typography fontWeight={700} fontSize={15}>{s.site}</Typography>
                      <Typography sx={{fontSize: 12, color: materialColors.muted, mt: 0.4, fontVariantNumeric: 'tabular-nums'}}>
                        Purchases {inr(s.purchases)} · Due {inr(s.pending)}
                      </Typography>
                    </Box>
                  </AccordionSummary>
                  <AccordionDetails sx={{pt: 0}}>
                    {expanded === s.site_id && (
                      <SiteHistory
                        key={query + version}
                        vendorId={id}
                        section={s}
                        filters={filters}
                        onOpening={r => {
                          setOpening(r);
                          setModal('opening');
                        }}
                      />
                    )}
                  </AccordionDetails>
                </Accordion>
              ))}
          </Stack>

          <Button
            variant="outlined"
            fullWidth
            onClick={() => navigate(`/materials/report?vendor_id=${id}&${query}`, {state: {returnTo: location.pathname + location.search}})}
          >
            View Vendor Ledger
          </Button>

          <Typography variant="h6">Payment history</Typography>
          {!payments?.rows.length && <Typography variant="body2" sx={{color: materialColors.muted}}>No payments in this period.</Typography>}
          <Stack spacing={1.5}>
            {payments?.rows.map(p => (
              <Card key={p.id} sx={{p: 2}}>
                <Stack spacing={1}>
                  <Box sx={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 1}}>
                    <Typography fontWeight={700} sx={{fontVariantNumeric: 'tabular-nums'}}>
                      {formatDateIndian(p.date)}
                    </Typography>
                    <Typography fontWeight={700} sx={{fontVariantNumeric: 'tabular-nums'}}>
                      {inr(p.total)}
                    </Typography>
                  </Box>
                  <Typography variant="body2" sx={{color: materialColors.muted}}>
                    {p.method} · {p.reference || 'No reference'} · Payment #{p.id}
                  </Typography>
                  {p.allocations.map(a => (
                    <Typography variant="body2" key={a.id} sx={{fontVariantNumeric: 'tabular-nums'}}>
                      {a.site} · {a.purchase_id ? `Purchase #${a.purchase_id}` : `Opening balance #${a.opening_id}`} · {inr(a.amount)}
                    </Typography>
                  ))}
                  {p.notes && <Typography variant="body2">{p.notes}</Typography>}
                  {p.reversed_on ? (
                    <Alert severity="warning">Reversed on {formatDateIndian(p.reversed_on)}: {p.correction_reason}</Alert>
                  ) : (
                    <Button
                      color="error"
                      variant="outlined"
                      size="small"
                      sx={{alignSelf: 'flex-start'}}
                      onClick={() => {
                        setPayment(p);
                        setModal('reverse');
                      }}
                    >
                      Reverse payment
                    </Button>
                  )}
                </Stack>
              </Card>
            ))}
          </Stack>

          {!!payments?.total && (
            <Stack direction="row" sx={{justifyContent: 'space-between'}}>
              <Button variant="outlined" size="small" disabled={!paymentOffset} onClick={() => setPaymentOffset(n => Math.max(0, n - 30))}>
                Previous payments
              </Button>
              <Button variant="outlined" size="small" disabled={paymentOffset + 30 >= payments.total} onClick={() => setPaymentOffset(n => n + 30)}>
                Next payments
              </Button>
            </Stack>
          )}

          {modal === 'vendor' && <VendorForm vendor={data} onClose={() => setModal('')} onSaved={saved} />}
          {modal === 'opening' && <OpeningForm vendorId={id} sites={sites} opening={opening} onClose={() => setModal('')} onSaved={saved} />}
          {modal === 'payment' && <MaterialPaymentForm vendorId={id} vendor={data} sites={sites} onClose={() => setModal('')} onSaved={saved} />}
          {modal === 'reverse' && <CorrectionForm title="Reverse vendor payment" path={`/payments/${payment.id}/reverse`} onClose={() => setModal('')} onSaved={saved} />}
        </>
      )}
    </MaterialSurface>
  );
}
