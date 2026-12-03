import React, {useCallback, useEffect, useRef, useState} from 'react';
import {useNavigate, useLocation, useSearchParams} from 'react-router-dom';
import {Alert, Box, Button, Card, CircularProgress, Stack, Typography} from '@mui/material';
import MaterialSurface from '../components/MaterialSurface';
import api from '../api/client';
import {Choice, Field} from '../components/MaterialsForms';
import {errorMessage, indianBusinessDate, inr, materialColors} from '../utils/materials';
import {ledgerMaterials, materialReportSections} from '../utils/materialReportData';
import {generateMaterialsDocumentHtml, openPrintableDocument} from '../utils/printableDocument';
import {formatDateIndian} from '../utils/dateUtils';

export default function MaterialReport() {
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [sites, setSites] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [vendorTotal, setVendorTotal] = useState(0);
  const requestVersion = useRef(0);

  const ym = (params.get('period') || indianBusinessDate().slice(0, 7)).split('-').map(Number);
  const start = params.get('start') || `${ym[0]}-${String(ym[1]).padStart(2, '0')}-01`;
  const end = params.get('end') || `${ym[0]}-${String(ym[1]).padStart(2, '0')}-${new Date(ym[0], ym[1], 0).getDate()}`;
  const query = JSON.stringify({start, end, site_id: params.get('site_id') || undefined, vendor_id: params.get('vendor_id') || undefined});

  const load = useCallback(async () => {
    const version = ++requestVersion.current;
    setLoading(true);
    setError('');
    try {
      const r = await api.get('/materials/reports', {params: JSON.parse(query)});
      if (version === requestVersion.current) setData(r.data);
    } catch (e) {
      if (version === requestVersion.current) {
        setData(null);
        setError(errorMessage(e));
      }
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) load();
    });
    return () => {active = false;};
  }, [load]);

  useEffect(() => {
    Promise.all([api.get('/sites'), api.get('/materials/vendors', {params: {limit: 200}})])
      .then(([s, v]) => {
        setSites(s.data);
        setVendors(v.data.rows);
        setVendorTotal(v.data.total);
      })
      .catch(e => setError(errorMessage(e)));
  }, []);

  const moreVendors = vendors.length < vendorTotal
    ? async () => {
        try {
          const r = await api.get('/materials/vendors', {params: {limit: 200, offset: vendors.length}});
          setVendors(old => [...old, ...r.data.rows]);
        } catch (e) {
          setError(errorMessage(e));
        }
      }
    : undefined;

  const filter = (k, v) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    setParams(p);
  };

  const title = data?.vendor ? 'Vendor statement' : data?.site ? 'Site expense report' : 'Material purchase report';
  const sections = data ? materialReportSections(data) : [];

  const exportFile = async format => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const exporter = await import('../utils/materialReportExports');
      await (format === 'pdf' ? exporter.exportMaterialPdf : exporter.exportMaterialExcel)(data, title);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const print = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await openPrintableDocument({
        title,
        filename: 'Materials_Report.html',
        contentHtml: generateMaterialsDocumentHtml({
          title,
          subtitle: `${formatDateIndian(start)} to ${formatDateIndian(end)} · All amounts INR`,
          sections,
        }),
      });
      if (!result.success) setError('Unable to open the printable document. Please allow the report window.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <MaterialSurface>
      <Button
        variant="text"
        sx={{alignSelf: 'start', color: '#52525b', px: 1, ml: -1, minHeight: 36}}
        onClick={() => navigate(location.state?.returnTo?.startsWith('/materials') ? location.state.returnTo : '/materials')}
      >
        ← Materials
      </Button>

      <Typography variant="h5">{title}</Typography>

      <Box sx={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5}}>
        <Field type="date" label="From date" value={start} onChange={v => filter('start', v)} slotProps={{inputLabel: {shrink: true}}} />
        <Field type="date" label="To date" value={end} onChange={v => filter('end', v)} slotProps={{inputLabel: {shrink: true}}} />
      </Box>

      <Box sx={{display: 'grid', gridTemplateColumns: {xs: '1fr', sm: '1fr 1fr'}, gap: 1.5}}>
        <Choice label="Site" all="All sites" rows={sites} value={params.get('site_id') || ''} onChange={v => filter('site_id', v)} />
        <Choice
          label="Vendor"
          all="All vendors"
          rows={data?.vendor && !vendors.some(v => v.id === data.vendor.id) ? [...vendors, data.vendor] : vendors}
          value={params.get('vendor_id') || ''}
          onChange={v => filter('vendor_id', v)}
          onLoadMore={moreVendors}
        />
      </Box>

      {error && <Alert severity="error" action={<Button size="small" onClick={load}>Retry</Button>}>{error}</Alert>}

      {loading ? (
        <Box sx={{display: 'flex', justifyContent: 'center', py: 3}}>
          <CircularProgress size={24} sx={{color: materialColors.ink}} />
        </Box>
      ) : data && (
        <>
          <Card sx={{p: 2}}>
            <Stack spacing={1}>
              {sections[0].rows.map(([label, value]) => (
                <Box key={label} sx={{display: 'flex', justifyContent: 'space-between', gap: 2}}>
                  <Typography variant="body2" sx={{color: materialColors.muted}}>{label}</Typography>
                  <Typography
                    sx={{
                      fontSize: 13.5,
                      fontWeight: 600,
                      color: materialColors.ink,
                      whiteSpace: typeof value === 'number' ? 'nowrap' : 'normal',
                      flexShrink: typeof value === 'number' ? 0 : 1,
                      overflowWrap: typeof value === 'number' ? 'normal' : 'anywhere',
                      textAlign: 'right',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {typeof value === 'number' ? inr(value) : value}
                  </Typography>
                </Box>
              ))}
            </Stack>
          </Card>

          <Alert severity="info">
            Category breakdowns show item costs. Invoice transport, other charges and discounts are included in vendor totals and total material expenses.
          </Alert>

          <Box sx={{display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 1}}>
            <Button variant="contained" disabled={busy} onClick={() => exportFile('pdf')}>PDF</Button>
            <Button variant="outlined" disabled={busy} onClick={() => exportFile('excel')}>Excel</Button>
            <Button variant="outlined" disabled={busy} onClick={print}>Print</Button>
          </Box>

          <Typography variant="h6">Dated ledger</Typography>
          {!data.events.length && (
            <Typography variant="body2" sx={{color: materialColors.muted}}>No transactions in this date range.</Typography>
          )}
          <Stack spacing={1.25}>
            {data.events.map((e, index) => {
              const materials = ledgerMaterials(data, e);
              return (
                <Card key={index} sx={{p: 1.75}}>
                  <Typography fontWeight={700} fontSize={14}>{e.kind} #{e.id}</Typography>
                  {materials && <Typography sx={{fontSize: 13, mt: 0.3, color: materialColors.ink}}>{materials}</Typography>}
                  <Typography variant="body2" sx={{color: materialColors.muted, mt: 0.3}}>
                    {formatDateIndian(e.date)} · {e.site} · {e.vendor}
                  </Typography>
                  <Typography sx={{fontSize: 13, mt: 0.5, fontVariantNumeric: 'tabular-nums'}}>
                    Debit {inr(e.debit)} · Credit {inr(e.credit)}
                  </Typography>
                  <Typography sx={{fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums'}}>
                    Outstanding at day end {inr(e.balance)}
                  </Typography>
                  {e.reason && <Typography variant="body2" sx={{color: materialColors.muted, mt: 0.3}}>{e.reason}</Typography>}
                </Card>
              );
            })}
          </Stack>
        </>
      )}
    </MaterialSurface>
  );
}
