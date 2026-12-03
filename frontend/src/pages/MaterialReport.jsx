import React, {useCallback, useEffect, useRef, useState} from 'react';
import {useNavigate, useLocation, useSearchParams} from 'react-router-dom';
import {Alert, Box, Button, CircularProgress, Typography} from '@mui/material';
import MaterialSurface from '../components/MaterialSurface';
import MaterialPurchaseReportView from '../components/MaterialPurchaseReportView';
import VendorLedgerView from '../components/VendorLedgerView';
import api from '../api/client';
import {Choice, Field} from '../components/MaterialsForms';
import {errorMessage, indianBusinessDate, materialColors} from '../utils/materials';
import {
  generateMaterialPurchaseReportHtml,
  generateVendorLedgerHtml,
  openPrintableDocument,
} from '../utils/printableDocument';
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
  const query = JSON.stringify({
    start,
    end,
    site_id: params.get('site_id') || undefined,
    vendor_id: params.get('vendor_id') || undefined,
  });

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

  const isVendorLedger = Boolean(data?.vendor || params.get('vendor_id'));
  const title = isVendorLedger ? 'Vendor Ledger' : 'Material Purchase Report';

  const exportFile = async format => {
    if (busy || !data) return;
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
    if (busy || !data) return;
    setBusy(true);
    try {
      const html = data.vendor ? generateVendorLedgerHtml(data) : generateMaterialPurchaseReportHtml(data);
      const docTitle = data.vendor
        ? `Vendor Ledger — ${data.vendor.name} (${formatDateIndian(start)}–${formatDateIndian(end)})`
        : `Material Purchase Report (${formatDateIndian(start)}–${formatDateIndian(end)})`;
      const result = await openPrintableDocument({
        title: docTitle,
        filename: data.vendor ? `Vendor_Ledger_${data.vendor.name.replace(/\s+/g, '_')}.html` : 'Material_Purchase_Report.html',
        contentHtml: html,
      });
      if (!result.success) setError('Unable to open the printable document. Please allow the report window.');
    } finally {
      setBusy(false);
    }
  };

  const backTarget = location.state?.returnTo?.startsWith('/materials') ? location.state.returnTo : '/materials';

  return (
    <MaterialSurface>
      <Button
        variant="text"
        sx={{alignSelf: 'start', color: '#52525b', px: 1, ml: -1, minHeight: 36}}
        onClick={() => navigate(backTarget)}
      >
        ← {backTarget.includes('/vendors/') ? 'Vendor' : 'Materials'}
      </Button>

      <Typography variant="h5">{title}</Typography>

      {/* Report-only filters with explicit "All sites" and "All vendors" defaults */}
      <Box sx={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5}}>
        <Field type="date" label="From date" value={start} onChange={v => filter('start', v)} slotProps={{inputLabel: {shrink: true}}} />
        <Field type="date" label="To date" value={end} onChange={v => filter('end', v)} slotProps={{inputLabel: {shrink: true}}} />
      </Box>

      <Box sx={{display: 'grid', gridTemplateColumns: {xs: '1fr', sm: '1fr 1fr'}, gap: 1.5}}>
        <Choice
          label="Site"
          all="All sites"
          rows={sites}
          value={params.get('site_id') || ''}
          onChange={v => filter('site_id', v)}
          slotProps={{select: {displayEmpty: true}}}
        />
        <Choice
          label="Vendor"
          all="All vendors"
          rows={data?.vendor && !vendors.some(v => v.id === data.vendor.id) ? [...vendors, data.vendor] : vendors}
          value={params.get('vendor_id') || ''}
          onChange={v => filter('vendor_id', v)}
          onLoadMore={moreVendors}
          slotProps={{select: {displayEmpty: true}}}
        />
      </Box>

      {error && <Alert severity="error" action={<Button size="small" onClick={load}>Retry</Button>}>{error}</Alert>}

      {loading ? (
        <Box sx={{display: 'flex', justifyContent: 'center', py: 3}}>
          <CircularProgress size={24} sx={{color: materialColors.ink}} />
        </Box>
      ) : data && (
        data.vendor ? (
          <VendorLedgerView
            data={data}
            busy={busy}
            onExportPdf={() => exportFile('pdf')}
            onExportExcel={() => exportFile('excel')}
            onPrint={print}
          />
        ) : (
          <MaterialPurchaseReportView
            data={data}
            busy={busy}
            onExportPdf={() => exportFile('pdf')}
            onExportExcel={() => exportFile('excel')}
            onPrint={print}
          />
        )
      )}
    </MaterialSurface>
  );
}
