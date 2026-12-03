import React, {useEffect, useState} from 'react';
import {Box, Button, Checkbox, FormControlLabel, Stack, Typography} from '@mui/material';
import api from '../api/client';
import {useMaterialWrite} from '../utils/useMaterialWrite';
import {Amount, Choice, Field, FormDialog} from './MaterialsForms';
import {errorMessage, indianBusinessDate, inr, materialColors, methods} from '../utils/materials';
import {LedgerHeading} from './MaterialSurface';
import {formatDateIndian} from '../utils/dateUtils';

const initialsOf = (name) =>
  String(name || '')
    .split(/\s+/)
    .filter(Boolean)
    .map(w => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase() || '?';

export default function MaterialPaymentForm({vendorId, vendor, sites, onClose, onSaved}) {
  const [form, setForm] = useState({vendor_id: Number(vendorId), date: indianBusinessDate(), total: '', method: 'UPI', reference: '', notes: ''});
  const [mode, setMode] = useState('Automatic');
  const [site, setSite] = useState('');
  const [rows, setRows] = useState([]);
  const [amounts, setAmounts] = useState({});
  const [offset, setOffset] = useState(0);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState(null);
  const [confirmed, setConfirmed] = useState(false);
  const {run, busy, error, setError} = useMaterialWrite();

  useEffect(() => {
    let alive = true;
    Promise.resolve().then(() => {
      if (alive) setLoading(true);
    });
    api
      .get(`/materials/vendors/${vendorId}/obligations`, {params: {limit: 100, offset}})
      .then(r => {
        if (alive) {
          setRows(old => (offset ? [...old, ...r.data] : r.data));
          setMore(r.data.length === 100);
        }
      })
      .catch(e => {
        if (alive) setError(errorMessage(e));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {alive = false;};
  }, [vendorId, offset, setError]);

  const reset = () => {
    setPreview(null);
    setConfirmed(false);
  };
  const update = (k, v) => {
    setForm(f => ({...f, [k]: v}));
    reset();
  };
  const field = k => ({value: form[k], onChange: v => update(k, v)});
  const payload = () => ({
    ...form,
    ...(site ? {site_ids: [Number(site)]} : {}),
    ...(mode === 'Manual'
      ? {
          allocations: rows
            .filter(r => Number(amounts[`${r.kind}-${r.id}`]) > 0)
            .map(r => ({kind: r.kind, id: r.id, site_id: r.site_id, amount: amounts[`${r.kind}-${r.id}`]})),
        }
      : {}),
  });

  const submit = () => {
    if (!preview) {
      run('/payments/preview', payload(), p => setPreview(p), 'post', false);
      return;
    }
    if (!confirmed) {
      setError('Confirm the allocation breakdown before recording the payment.');
      return;
    }
    run('/payments', payload(), onSaved);
  };

  return (
    <FormDialog
      title="Record payment"
      busy={busy}
      error={error}
      onClose={onClose}
      onSubmit={submit}
      submit={preview ? 'Record payment' : 'Review allocation'}
    >
      {vendor && (
        <Box sx={{p: 2, bgcolor: '#ffffff', border: `1px solid ${materialColors.line}`, borderRadius: '14px'}}>
          <LedgerHeading
            chevron={false}
            icon={initialsOf(vendor.name)}
            title={vendor.name}
            subtitle={`Outstanding ${inr(vendor.summary.outstanding)}`}
          />
        </Box>
      )}

      <Box sx={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5}}>
        <Field
          label="Payment date"
          type="date"
          required
          {...field('date')}
          slotProps={{inputLabel: {shrink: true}, htmlInput: {max: indianBusinessDate()}}}
        />
        <Choice label="Payment method" rows={methods} {...field('method')} />
      </Box>

      <Amount label="Payment amount (₹)" required {...field('total')} />

      <Typography sx={{fontSize: 11, fontWeight: 700, letterSpacing: '0.07em', color: materialColors.muted}}>
        ALLOCATE BY SITE
      </Typography>
      <Box sx={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5}}>
        <Choice
          label="Sites"
          value={site}
          onChange={v => {
            setSite(v);
            setAmounts({});
            reset();
          }}
          rows={sites}
          all="All sites"
        />
        <Choice
          label="Allocation"
          value={mode}
          onChange={v => {
            setMode(v);
            reset();
          }}
          rows={['Automatic', 'Manual']}
        />
      </Box>

      {mode === 'Automatic' && (
        <Typography sx={{fontSize: 12, color: materialColors.muted}}>Oldest eligible dues first.</Typography>
      )}

      {mode === 'Manual' && (
        <Stack spacing={1.5}>
          {rows
            .filter(r => Number(r.pending) > 0 && (!site || r.site_id === Number(site)))
            .map(r => (
              <Box key={`${r.kind}-${r.id}`} sx={{border: `1px solid ${materialColors.line}`, borderRadius: '14px', p: 2, bgcolor: '#ffffff'}}>
                <Typography fontWeight={700} fontSize={14}>
                  {sites.find(s => s.id === r.site_id)?.name} · {r.kind === 'opening' ? 'Opening balance' : 'Purchase'} #{r.id}
                </Typography>
                <Typography variant="body2" sx={{color: materialColors.muted, mb: 1, fontVariantNumeric: 'tabular-nums'}}>
                  {formatDateIndian(r.date)}
                  {r.kind === 'purchase' && r.items?.length ? ` · ${r.items.map(i => `${i.category_name} ${Number(i.quantity)} ${i.unit}`).join(', ')}` : ''}
                  {' · '}Outstanding {inr(r.pending)}
                </Typography>
                <Amount
                  label={`Allocate to ${r.kind} ${r.id} (₹)`}
                  value={amounts[`${r.kind}-${r.id}`] || ''}
                  onChange={v => {
                    setAmounts({...amounts, [`${r.kind}-${r.id}`]: v});
                    reset();
                  }}
                />
              </Box>
            ))}
          {more && (
            <Button variant="outlined" disabled={loading} onClick={() => setOffset(o => o + 100)}>
              Load more outstanding entries
            </Button>
          )}
        </Stack>
      )}

      <Box component="details">
        <Typography component="summary" sx={{fontSize: 13, fontWeight: 600, color: materialColors.muted, cursor: 'pointer', py: 0.5}}>
          Reference & notes
        </Typography>
        <Stack spacing={1.75} sx={{pt: 1.5}}>
          <Field label="Transaction / reference number" {...field('reference')} slotProps={{htmlInput: {maxLength: 100}}} />
          <Field label="Notes" multiline {...field('notes')} slotProps={{htmlInput: {maxLength: 2000}}} />
        </Stack>
      </Box>

      {loading && <Typography sx={{fontSize: 13, color: materialColors.muted}}>Loading outstanding entries…</Typography>}

      {preview && (
        <>
          <Typography sx={{fontSize: 11, fontWeight: 700, color: materialColors.muted, letterSpacing: '0.07em'}}>
            REVIEW ALLOCATION
          </Typography>
          <Box sx={{bgcolor: '#ffffff', border: `1px solid ${materialColors.line}`, borderRadius: '14px', overflow: 'hidden'}}>
            {preview.allocations.map((r, idx) => (
              <Box
                key={`${r.kind}-${r.id}`}
                sx={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 2,
                  px: 2,
                  py: 1.25,
                  borderTop: idx > 0 ? `1px solid ${materialColors.line}` : 'none',
                }}
              >
                <Typography sx={{fontSize: 13.5, color: materialColors.ink}}>
                  {sites.find(s => s.id === r.site_id)?.name} · {r.kind === 'opening' ? 'Opening balance' : 'Purchase'} #{r.id}
                </Typography>
                <Typography sx={{fontSize: 14, fontWeight: 700, fontVariantNumeric: 'tabular-nums', flexShrink: 0}}>
                  {inr(r.amount)}
                </Typography>
              </Box>
            ))}
          </Box>
          <Box sx={{bgcolor: '#ffffff', color: materialColors.ink, border: `1px solid ${materialColors.line}`, borderRadius: '14px', p: 2.25}}>
            <Box sx={{display: 'flex', justifyContent: 'space-between', pb: 1.5, borderBottom: `1px solid ${materialColors.line}`}}>
              <Typography sx={{fontSize: 14, color: materialColors.muted}}>Payment total</Typography>
              <Typography sx={{fontSize: 17, fontWeight: 700, color: materialColors.ink, fontVariantNumeric: 'tabular-nums'}}>{inr(preview.total)}</Typography>
            </Box>
            {vendor && (
              <Box sx={{display: 'flex', justifyContent: 'space-between', pt: 1.5}}>
                <Typography sx={{fontSize: 14, color: materialColors.muted}}>Remaining due</Typography>
                <Typography sx={{fontSize: 16, fontWeight: 700, color: Number(vendor.summary.outstanding) - Number(preview.total) > 0 ? materialColors.pending : materialColors.paid, fontVariantNumeric: 'tabular-nums'}}>
                  {inr(Number(vendor.summary.outstanding) - Number(preview.total))}
                </Typography>
              </Box>
            )}
          </Box>
          <FormControlLabel
            control={<Checkbox checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />}
            label="I confirm the payment and these allocations"
          />
        </>
      )}
    </FormDialog>
  );
}
