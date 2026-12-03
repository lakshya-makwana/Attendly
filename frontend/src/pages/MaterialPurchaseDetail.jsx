import React, {useCallback, useEffect, useState} from 'react';
import {useNavigate, useLocation, useParams} from 'react-router-dom';
import {Alert, Box, Button, Card, CircularProgress, Divider, Stack, Typography} from '@mui/material';
import MaterialSurface, {MaterialTotals} from '../components/MaterialSurface';
import api from '../api/client';
import {CorrectionForm, PurchaseForm} from '../components/MaterialsForms';
import {Status} from './Materials';
import {errorMessage, inr, materialColors} from '../utils/materials';
import {formatDateIndian} from '../utils/dateUtils';

export default function MaterialPurchaseDetail() {
  const {id} = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [modal, setModal] = useState('');
  const [lookups, setLookups] = useState(null);

  const load = useCallback(async () => {
    try {
      const r = await api.get(`/materials/purchases/${id}`);
      setData(r.data);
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

  const refresh = async () => {
    const [s, v, c] = await Promise.all([
      api.get('/sites'),
      api.get('/materials/vendors', {params: {limit: 200}}),
      api.get('/materials/categories'),
    ]);
    const rows = v.data.rows;
    const vendorOffset = rows.length;
    if (data && !rows.some(row => row.id === data.vendor_id)) {
      const current = await api.get(`/materials/vendors/${data.vendor_id}`);
      rows.push(current.data);
    }
    setLookups({sites: s.data, vendors: rows, categories: c.data, vendorTotal: v.data.total, vendorOffset});
  };

  const moreVendors = lookups && lookups.vendorOffset < lookups.vendorTotal
    ? async () => {
        try {
          const r = await api.get('/materials/vendors', {params: {limit: 200, offset: lookups.vendorOffset}});
          setLookups(old => ({
            ...old,
            vendorOffset: Math.max(old.vendorOffset, lookups.vendorOffset + r.data.rows.length),
            vendors: [...old.vendors, ...r.data.rows.filter(v => !old.vendors.some(row => row.id === v.id))],
          }));
        } catch (e) {
          setError(errorMessage(e));
        }
      }
    : undefined;

  const saved = async row => {
    setModal('');
    if (row?.id && row.id !== Number(id)) navigate(`/materials/purchases/${row.id}`);
    else await load();
  };

  return (
    <MaterialSurface>
      <Button
        variant="text"
        sx={{alignSelf: 'start', color: '#52525b', px: 1, ml: -1, minHeight: 36}}
        onClick={() => navigate(location.state?.returnTo?.startsWith('/materials') ? location.state.returnTo : '/materials')}
      >
        ← Purchases
      </Button>

      {error && <Alert severity="error" action={<Button size="small" onClick={load}>Retry</Button>}>{error}</Alert>}

      {!data && !error ? (
        <Box sx={{display: 'flex', justifyContent: 'center', py: 3}}>
          <CircularProgress size={24} sx={{color: materialColors.ink}} />
        </Box>
      ) : data && (
        <>
          <Box sx={{display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 1.5, flexWrap: 'wrap'}}>
            <Box>
              <Typography variant="h5">Purchase #{data.id}</Typography>
              <Typography variant="body2" sx={{color: materialColors.muted, mt: 0.3}}>
                {formatDateIndian(data.date)} · {data.site}
              </Typography>
            </Box>
            <Status value={data.status} />
          </Box>

          <Box sx={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, flexWrap: 'wrap'}}>
            <Button variant="outlined" size="small" onClick={() => navigate(`/materials/vendors/${data.vendor_id}`)}>
              {data.vendor}
            </Button>
            <Typography variant="body2" sx={{color: materialColors.muted}}>
              Invoice: <Box component="strong" sx={{color: materialColors.ink}}>{data.invoice || '—'}</Box>
            </Typography>
          </Box>

          <MaterialTotals label="Purchase cost" total={data.total} paid={data.paid} pending={data.pending} />

          <Card sx={{p: 2}}>
            <Stack spacing={1.5}>
              {data.items.map((i, idx) => (
                <Box key={i.id} sx={{pt: idx > 0 ? 1.5 : 0, borderTop: idx > 0 ? `1px solid ${materialColors.line}` : 'none'}}>
                  <Box sx={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 2}}>
                    <Typography fontWeight={700} fontSize={14}>{i.category_name}</Typography>
                    <Typography fontWeight={700} fontSize={14} sx={{fontVariantNumeric: 'tabular-nums'}}>{inr(i.cost)}</Typography>
                  </Box>
                  <Typography variant="body2" sx={{color: materialColors.muted, mt: 0.25, fontVariantNumeric: 'tabular-nums'}}>
                    {Number(i.quantity)} {i.unit} × {inr(i.rate)}
                  </Typography>
                </Box>
              ))}
            </Stack>
          </Card>

          <Card sx={{p: 2}}>
            <Stack spacing={1}>
              {[
                ['Subtotal', data.subtotal],
                ['Transport', data.transport],
                ['Other charges', data.other],
                ['Discount', data.discount],
              ].map(([label, amount]) => (
                <Box key={label} sx={{display: 'flex', justifyContent: 'space-between', fontSize: 13.5}}>
                  <Typography variant="body2" sx={{color: materialColors.muted}}>{label}</Typography>
                  <Typography variant="body2" sx={{fontWeight: 600, color: materialColors.ink, fontVariantNumeric: 'tabular-nums'}}>
                    {inr(amount)}
                  </Typography>
                </Box>
              ))}
              <Divider sx={{borderColor: materialColors.line}} />
              <Box sx={{display: 'flex', justifyContent: 'space-between'}}>
                <Typography fontWeight={700}>Total</Typography>
                <Typography fontWeight={800} sx={{fontVariantNumeric: 'tabular-nums'}}>{inr(data.total)}</Typography>
              </Box>
            </Stack>
          </Card>

          {data.notes && (
            <Card sx={{p: 2}}>
              <Typography variant="body2" sx={{whiteSpace: 'pre-wrap', overflowWrap: 'anywhere'}}>
                {data.notes}
              </Typography>
            </Card>
          )}

          {data.cancelled_on && (
            <Alert severity="warning">Cancelled on {formatDateIndian(data.cancelled_on)}: {data.correction_reason}</Alert>
          )}

          {data.replaces_id && (
            <Button variant="outlined" onClick={() => navigate(`/materials/purchases/${data.replaces_id}`)}>
              View original purchase #{data.replaces_id}
            </Button>
          )}

          {!data.cancelled_on && (
            <Box sx={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25}}>
              <Button
                variant="outlined"
                onClick={async () => {
                  try {
                    await refresh();
                    setModal('edit');
                  } catch (e) {
                    setError(errorMessage(e));
                  }
                }}
              >
                Correct purchase
              </Button>
              <Button color="error" variant="outlined" onClick={() => setModal('cancel')}>
                Cancel purchase
              </Button>
            </Box>
          )}

          <Typography variant="h6">Payment allocation history</Typography>
          {!data.payments.length && <Typography variant="body2" sx={{color: materialColors.muted}}>No payments recorded.</Typography>}
          <Stack spacing={1.5}>
            {data.payments.map(p => (
              <Card key={p.id} sx={{p: 2}}>
                <Box sx={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 1}}>
                  <Typography fontWeight={700} sx={{fontVariantNumeric: 'tabular-nums'}}>{formatDateIndian(p.date)}</Typography>
                  <Typography fontWeight={700} sx={{fontVariantNumeric: 'tabular-nums'}}>{inr(p.allocated)}</Typography>
                </Box>
                <Typography variant="body2" sx={{color: materialColors.muted, mt: 0.4}}>
                  {p.method} · {p.reference || 'No reference'}
                </Typography>
                <Typography variant="body2" sx={{color: materialColors.muted, fontVariantNumeric: 'tabular-nums'}}>
                  Payment #{p.id} · Total payment {inr(p.total)}
                </Typography>
                {p.reversed_on && (
                  <Alert severity="warning" sx={{mt: 1}}>
                    Reversed {formatDateIndian(p.reversed_on)}: {p.correction_reason}
                  </Alert>
                )}
              </Card>
            ))}
          </Stack>

          {modal === 'edit' && lookups && (
            <PurchaseForm {...lookups} purchase={data} onMoreVendors={moreVendors} onRefresh={refresh} onClose={() => setModal('')} onSaved={saved} />
          )}
          {modal === 'cancel' && (
            <CorrectionForm title="Cancel purchase" path={`/purchases/${id}/correct`} onClose={() => setModal('')} onSaved={saved} />
          )}
        </>
      )}
    </MaterialSurface>
  );
}
